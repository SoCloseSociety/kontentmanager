"""Ingest API: scan a volume, run ingestion for a volume_uuid + project_id."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from fastapi import APIRouter
from pydantic import BaseModel

from app.api.schemas import err, ok
from app.services import destinations
from app.services.detection import DetectionService, build_signal_from_exif
from app.services.disk_watcher import disk_watcher
from app.services.exif_reader import read_many
from app.services.ingest import IngestOrchestrator, request_cancel
from app.services.scanner import Scanner, ScanResult
from app.services.source_cleaner import clear_sources

router = APIRouter(prefix="/api/ingest", tags=["ingest"])


class ScanRequest(BaseModel):
    volume_uuid: str
    include_other: bool = False


class IngestRequest(BaseModel):
    volume_uuid: str
    project_id: str
    destination_root: str | None = None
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


def _card_for(volume_uuid: str) -> dict[str, Any] | None:
    return next((c for c in disk_watcher.snapshot() if c.get("volume_uuid") == volume_uuid), None)


def _mounted_roots() -> list[Path]:
    return [Path(c["mount_point"]) for c in disk_watcher.snapshot() if c.get("mount_point")]


def _within(path: Path, roots: list[Path]) -> bool:
    try:
        resolved = path.resolve()
    except OSError:
        return False
    for root in roots:
        try:
            rr = root.resolve()
        except OSError:
            continue
        if resolved == rr or rr in resolved.parents:
            return True
    return False


@router.get("/destinations")
async def list_destinations(project_id: str | None = None) -> dict[str, Any]:
    backup_uuid = None
    if project_id:
        from app.services.project_manager import ProjectManager

        target = await ProjectManager().get_backup_target(project_id)
        backup_uuid = target.volume_uuid if target else None
    return ok(destinations.list_destinations(backup_volume_uuid=backup_uuid))


@router.post("/scan")
async def scan(req: ScanRequest) -> dict[str, Any]:
    card = _card_for(req.volume_uuid)
    if card is None or not card.get("mount_point"):
        return err("CARD_NOT_FOUND", "card not connected")
    scan_result = await Scanner().scan(
        Path(card["mount_point"]), req.volume_uuid, include_other=req.include_other
    )
    exifs = await read_many([f.path for f in scan_result.files[:64]])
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


@router.post("/run")
async def run(req: IngestRequest) -> dict[str, Any]:
    card = _card_for(req.volume_uuid)
    if card is None or not card.get("mount_point"):
        return err("CARD_NOT_FOUND", "card not connected")
    scan_result = await Scanner().scan(
        Path(card["mount_point"]), req.volume_uuid, include_other=req.include_other
    )
    if req.subpaths is not None:
        scan_result = _restrict_to(scan_result, req.subpaths)
        # A selection that resolves to nothing is a user-facing mistake, not a silent 0-file success
        # (e.g. stale paths after the card changed, or only sidecars selected).
        if not scan_result.files:
            return err("NO_FILES_SELECTED", "la selection ne correspond a aucun fichier importable")
    dest = Path(req.destination_root) if req.destination_root else None
    if dest is not None:
        # Reads are already containment-checked (browser.resolve_within); the write path must be too,
        # so a forged/buggy destination cannot offload a card to an arbitrary location on disk.
        from app.core import config as config_mod

        allowed = [Path(config_mod.load().library_root), *_mounted_roots()]
        if not _within(dest, allowed):
            return err("INVALID_DESTINATION", "destination hors de la bibliotheque et des volumes montes")
    result = await IngestOrchestrator().ingest(scan_result, req.project_id, destination_root=dest)
    return ok(result)


def _restrict_to(scan_result: ScanResult, subpaths: list[str]) -> ScanResult:
    """Keep only files under one of the selected volume-relative paths (folder prefix or exact file).

    Both sides are NFC-normalised (the scanner already is) so accented names selected in the browser
    are not silently dropped on macOS, where the filesystem may expose them as NFD.
    """
    import unicodedata

    wanted = [unicodedata.normalize("NFC", p.strip("/")) for p in subpaths if p.strip("/")]
    kept = [
        f
        for f in scan_result.files
        if any(f.relative_path == w or f.relative_path.startswith(w + "/") for w in wanted)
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
