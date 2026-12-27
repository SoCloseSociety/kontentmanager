"""Ingest API: scan a volume, run ingestion for a volume_uuid + project_id."""

from __future__ import annotations

from pathlib import Path, PurePosixPath
from typing import Any

from fastapi import APIRouter
from pydantic import BaseModel
from sqlalchemy import select

from app.api.schemas import err, ok
from app.core import config as config_mod
from app.db.models import CardMapping, ScanSession
from app.db.session import get_session
from app.services import destinations, import_runs, second_copy
from app.services.detection import DetectionService, build_signal_from_exif
from app.services.disk_watcher import disk_watcher
from app.services.exif_reader import read_many
from app.services.ingest import IngestOrchestrator, request_cancel
from app.services.project_manager import ProjectManager
from app.services.scanner import ScannedFile, Scanner, ScanResult
from app.services.source_cleaner import clear_sources, is_within

router = APIRouter(prefix="/api/ingest", tags=["ingest"])


class ScanRequest(BaseModel):
    volume_uuid: str
    include_other: bool = False


class IngestRequest(BaseModel):
    volume_uuid: str
    project_id: str
    destination_root: str | None = None
    # Another disk that receives a second verified copy of the project once the import is done.
    backup_root: str | None = None
    include_other: bool = False
    # When set, only files under these volume-relative paths (folders or exact files) are imported.
    subpaths: list[str] | None = None


class CancelRequest(BaseModel):
    volume_uuid: str


class ClearSourceItem(BaseModel):
    source: str
    content_hash: str


class ClearSourceRequest(BaseModel):
    items: list[ClearSourceItem]


def _mounted_roots() -> list[Path]:
    return [Path(c["mount_point"]) for c in disk_watcher.snapshot() if c.get("mount_point")]


@router.get("/destinations")
async def list_destinations(project_id: str | None = None) -> dict[str, Any]:
    backup_uuid = None
    if project_id:
        target = await ProjectManager().get_backup_target(project_id)
        backup_uuid = target.volume_uuid if target else None
    return ok(destinations.list_destinations(backup_volume_uuid=backup_uuid))


@router.post("/scan")
async def scan(req: ScanRequest) -> dict[str, Any]:
    card = disk_watcher.find(req.volume_uuid)
    if card is None:
        return err("CARD_NOT_FOUND", "support non connecté")
    scan_result = await Scanner().scan(
        Path(card["mount_point"]), req.volume_uuid, include_other=req.include_other
    )
    # Sample media across the whole card, not its first folder: a card often mixes several shoots.
    media = [f.path for f in scan_result.files if f.category not in ("sidecar", "other")]
    exifs = await read_many(media[:: max(1, len(media) // 64)][:64])
    signal = build_signal_from_exif(list(exifs.values()), card.get("volume_name"))
    detection = await DetectionService().detect(req.volume_uuid, signal)
    return ok(
        {
            "total_files": len(scan_result.files),
            "total_bytes": scan_result.total_bytes,
            "by_category": scan_result.category_counts(),
            "detection": detection.model_dump(mode="json"),
        }
    )


def backup_root_error(backup: Path, *firsts: Path) -> dict[str, Any] | None:
    """Error envelope when `backup` cannot hold a second copy of files living under `firsts`."""
    if not is_within(backup, [Path(config_mod.load().library_root), *_mounted_roots()]):
        return err("INVALID_DESTINATION", "deuxième copie hors de la bibliothèque et des volumes montés")
    if all(second_copy.same_disk(backup, first) for first in firsts):
        return err("SAME_DISK", "la deuxième copie doit aller sur un autre disque que la première")
    return None


async def _prepare(req: IngestRequest) -> tuple[ScanResult, Path | None] | dict[str, Any]:
    """Validate a request and scan the card. Returns the error envelope when it cannot run."""
    card = disk_watcher.find(req.volume_uuid)
    if card is None:
        return err("CARD_NOT_FOUND", "support non connecté")
    mount = Path(card["mount_point"])
    dest = Path(req.destination_root) if req.destination_root else None
    if dest is not None:
        # Reads are already containment-checked (browser.resolve_within); the write path must be too,
        # so a forged/buggy destination cannot offload a card to an arbitrary location on disk.
        allowed = [Path(config_mod.load().library_root), *_mounted_roots()]
        if not is_within(dest, allowed):
            return err("INVALID_DESTINATION", "destination hors de la bibliothèque et des volumes montés")
    if is_within(dest or Path(config_mod.load().library_root), [mount]):
        # A copy on the card itself protects nothing, and the next scan would pick it up again.
        return err("INVALID_DESTINATION", "la destination est sur le support à importer : choisis un autre disque")
    scan_result = await Scanner().scan(mount, req.volume_uuid, include_other=req.include_other)
    if req.subpaths is not None:
        scan_result = _restrict_to(scan_result, req.subpaths)
        # A selection that resolves to nothing is a user-facing mistake, not a silent 0-file success
        # (e.g. stale paths after the card changed, or only sidecars selected).
        if not scan_result.files:
            return err("NO_FILES_SELECTED", "la sélection ne correspond à aucun fichier importable")
    return scan_result, dest


@router.post("/start")
async def start(req: IngestRequest) -> dict[str, Any]:
    """Launch an import in the background and return its run at once; follow it with GET /runs."""
    prepared = await _prepare(req)
    if isinstance(prepared, dict):
        return prepared
    if await ProjectManager().get(req.project_id) is None:
        return err("PROJECT_NOT_FOUND", "projet introuvable")
    backup = Path(req.backup_root) if req.backup_root else None
    if backup is not None:
        card = disk_watcher.find(req.volume_uuid)
        if card is not None and is_within(backup, [Path(card["mount_point"])]):
            return err("INVALID_DESTINATION", "la deuxième copie est sur le support à importer")
        problem = backup_root_error(backup, prepared[1] or Path(config_mod.load().library_root))
        if problem is not None:
            return problem
    run_ = import_runs.start(prepared[0], req.project_id, prepared[1], backup)
    return ok(run_.to_dict())


@router.get("/history")
async def history(limit: int = 50) -> dict[str, Any]:
    """Past imports, newest first, across launches."""
    async with get_session() as s:
        rows = (
            await s.execute(select(ScanSession).order_by(ScanSession.started_at.desc()).limit(min(max(limit, 1), 200)))
        ).scalars().all()
        names = dict(
            (await s.execute(select(CardMapping.volume_uuid, CardMapping.volume_name))).tuples().all()
        )
    connected = {c["volume_uuid"]: c.get("volume_name") for c in disk_watcher.snapshot()}
    return ok(
        [
            {
                "id": r.id,
                "volume_name": connected.get(r.volume_uuid) or names.get(r.volume_uuid),
                "started_at": r.started_at.isoformat(),
                "ended_at": r.ended_at.isoformat() if r.ended_at else None,
                "total_files": r.total_files,
                "total_bytes": r.total_bytes,
                "status": r.status,
            }
            for r in rows
        ]
    )


@router.get("/runs")
async def list_runs() -> dict[str, Any]:
    return ok(import_runs.list_runs())


@router.post("/runs/{run_id}/clear-source")
async def clear_run_source(run_id: str) -> dict[str, Any]:
    """Free the card from what this run imported. Each file is re-verified before deletion."""
    return ok(import_runs.start_clear(run_id, _mounted_roots()).to_dict())


@router.post("/run")
async def run(req: IngestRequest) -> dict[str, Any]:
    """Blocking variant for scripts. The UI uses /start, see import_runs."""
    if req.backup_root:
        # Ignoring it would let the caller believe a second copy exists.
        return err("UNSUPPORTED", "la deuxième copie passe par /api/ingest/start")
    prepared = await _prepare(req)
    if isinstance(prepared, dict):
        return prepared
    result = await IngestOrchestrator().ingest(prepared[0], req.project_id, destination_root=prepared[1])
    return ok(result)


def _restrict_to(scan_result: ScanResult, subpaths: list[str]) -> ScanResult:
    """Keep only files under one of the selected volume-relative paths (folder prefix or exact file).

    Sidecars of a selected clip come along even when not selected: the gallery does not show them,
    so the user has no way to know an XML or SRT was left on the card.

    Both sides are NFC-normalised (the scanner already is) so accented names selected in the browser
    are not silently dropped on macOS, where the filesystem may expose them as NFD.
    """
    import unicodedata

    wanted = {unicodedata.normalize("NFC", p.strip("/")) for p in subpaths if p.strip("/")}

    def selected(f: ScannedFile) -> bool:
        path = PurePosixPath(f.relative_path)
        return f.relative_path in wanted or any(str(parent) in wanted for parent in path.parents)

    chosen = {f.relative_path for f in scan_result.files if selected(f)}
    groups = {f.group_key for f in scan_result.files if f.relative_path in chosen}
    kept = [
        f
        for f in scan_result.files
        if f.relative_path in chosen or (f.category == "sidecar" and f.group_key in groups)
    ]
    scan_result.files = kept
    scan_result.total_bytes = sum(f.size_bytes for f in kept)
    return scan_result


@router.post("/cancel")
async def cancel(req: CancelRequest) -> dict[str, Any]:
    """Ask an in-flight import for this card to stop at the next group boundary."""
    return ok({"cancelling": request_cancel(req.volume_uuid)})


@router.post("/clear-source")
async def clear_source(req: ClearSourceRequest) -> dict[str, Any]:
    """Free the card after a verified offload. Re-hashes each file and only deletes on a match."""
    items = [(Path(i.source), i.content_hash) for i in req.items]
    return ok(await clear_sources(items, allowed_roots=_mounted_roots()))
