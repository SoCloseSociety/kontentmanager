"""Cards API: list connected volumes + manage mappings."""

from __future__ import annotations

import asyncio
import hashlib
from pathlib import Path
from typing import Any

from fastapi import APIRouter
from fastapi.responses import FileResponse
from sqlalchemy import select

from app.api.schemas import MappingCreate, err, ok
from app.db.models import IngestedFile
from app.db.session import get_session
from app.services import browser, formats, ingest
from app.services.disk_watcher import disk_watcher
from app.services.project_manager import ProjectManager
from app.services.thumbnail import thumbnail_engine

router = APIRouter(prefix="/api/cards", tags=["cards"])


@router.get("")
async def list_cards() -> dict[str, Any]:
    svc = ProjectManager()
    cards = disk_watcher.snapshot()
    mappings = {m.volume_uuid: m.project_id for m in await svc.list_mappings()}
    for c in cards:
        c["mapped_project_id"] = mappings.get(c["volume_uuid"])
    return ok(cards)


def _mapping_dict(m: Any) -> dict[str, object]:
    # CardMapping is a SQLAlchemy model (no model_dump); serialise its fields explicitly.
    return {
        "volume_uuid": m.volume_uuid,
        "project_id": m.project_id,
        "volume_name": m.volume_name,
        "device_model": m.device_model,
        "first_seen_at": m.first_seen_at.isoformat() if m.first_seen_at else None,
        "last_seen_at": m.last_seen_at.isoformat() if m.last_seen_at else None,
        "notes": m.notes,
    }


@router.get("/mappings")
async def list_mappings() -> dict[str, Any]:
    svc = ProjectManager()
    rows = await svc.list_mappings()
    return ok([_mapping_dict(m) for m in rows])


@router.post("/mappings")
async def create_mapping(payload: MappingCreate) -> dict[str, Any]:
    svc = ProjectManager()
    # Record which drive this is while it is plugged in, so the link stays readable afterwards.
    card = disk_watcher.find(payload.volume_uuid)
    if card is not None:
        payload.volume_name = payload.volume_name or card.get("volume_name")
        payload.device_model = payload.device_model or card.get("device_model")
    row = await svc.upsert_mapping(payload)
    return ok(_mapping_dict(row))


@router.delete("/mappings/{volume_uuid}")
async def delete_mapping(volume_uuid: str) -> dict[str, Any]:
    svc = ProjectManager()
    await svc.delete_mapping(volume_uuid)
    return ok({"deleted": True})


@router.get("/{volume_uuid}/summary")
async def summary(volume_uuid: str) -> dict[str, Any]:
    """Fast content summary of a connected support (counts only, no EXIF/detection)."""
    card = disk_watcher.find(volume_uuid)
    if card is None:
        return err("CARD_NOT_FOUND", "support non connecté")

    from app.services.scanner import Scanner

    result = await Scanner().scan(Path(card["mount_point"]), volume_uuid, include_other=True)
    return ok(
        {
            "total_files": len(result.files),
            "total_bytes": result.total_bytes,
            "by_category": result.category_counts(),
        }
    )


async def _flag_imported(volume_uuid: str, entries: list[dict[str, Any]]) -> None:
    async with get_session() as s:
        rows = (
            await s.execute(
                select(IngestedFile.original_name, IngestedFile.size_bytes).where(
                    IngestedFile.source_volume_uuid == volume_uuid
                )
            )
        ).all()
    imported = {(name, size) for name, size in rows}
    for entry in entries:
        entry["already_imported"] = (entry["name"], entry["size_bytes"]) in imported


@router.get("/{volume_uuid}/gallery")
async def gallery(volume_uuid: str, path: str = "", recursive: bool = True) -> dict[str, Any]:
    """Flat list of viewable media on the card under a folder, for the pre-import gallery."""
    card = disk_watcher.find(volume_uuid)
    if card is None:
        return err("CARD_NOT_FOUND", "support non connecté")
    try:
        # Off the event loop: walking a full card takes seconds and would freeze a running import.
        listing = await asyncio.to_thread(browser.list_media, card["mount_point"], path, recursive)
    except ValueError as exc:
        return err("INVALID_PATH", str(exc))
    except OSError as exc:
        return err("VOLUME_UNREADABLE", f"lecture impossible : {exc.strerror or exc}")
    await _flag_imported(volume_uuid, listing["entries"])
    return ok(listing)


@router.get("/{volume_uuid}/media", response_model=None)
async def media(volume_uuid: str, path: str) -> FileResponse | dict[str, Any]:
    """Stream a media file from the card so it can be viewed/played before import (Range supported)."""
    import mimetypes

    card = disk_watcher.find(volume_uuid)
    if card is None:
        return err("CARD_NOT_FOUND", "support non connecté")
    try:
        target = browser.resolve_within(card["mount_point"], path)
    except ValueError:
        return err("INVALID_PATH", "chemin hors du support")
    if not target.is_file():
        return err("NOT_A_FILE", "ce n'est pas un fichier")
    media_type = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
    return FileResponse(target, media_type=media_type, filename=target.name)


@router.get("/{volume_uuid}/thumb", response_model=None)
async def thumb(volume_uuid: str, path: str) -> FileResponse | dict[str, Any]:
    """Thumbnail for a media file still on the card, so the browser previews before import."""
    card = disk_watcher.find(volume_uuid)
    if card is None:
        return err("CARD_NOT_FOUND", "support non connecté")
    try:
        target = browser.resolve_within(card["mount_point"], path)
    except ValueError:
        return err("INVALID_PATH", "chemin hors du support")
    if not target.is_file():
        return err("NOT_A_FILE", "ce n'est pas un fichier")
    category = formats.categorize(target.suffix.lower())
    if category not in ("photo", "raw", "video", "audio"):
        return err("NO_PREVIEW", "pas d'aperçu pour ce type")
    try:
        st = target.stat()
    except OSError:
        return err("NOT_A_FILE", "fichier illisible")
    # Cache key is path + size + mtime so an edited file regenerates but a re-browse hits the cache.
    key = hashlib.sha1(f"{target}:{st.st_size}:{st.st_mtime_ns}".encode()).hexdigest()
    cached = thumbnail_engine.cached_path(key)
    if not cached.exists():
        generated = await thumbnail_engine.generate(target, key, category)
        if generated is None:
            return err("THUMB_FAILED", "vignette impossible à générer")
    return FileResponse(cached, media_type="image/png")


@router.get("/{volume_uuid}/browse")
async def browse(volume_uuid: str, path: str = "") -> dict[str, Any]:
    """List the raw contents of a folder on the connected volume (everything, not just media).

    Each file is flagged already_imported when a file of the same name+size was ingested from this
    same card before, so the user can skip re-importing it. The ingest pipeline also dedups by hash,
    so this flag is a visual aid layered on top of a hard guarantee.
    """
    card = disk_watcher.find(volume_uuid)
    if card is None:
        return err("CARD_NOT_FOUND", "support non connecté")
    try:
        listing = await asyncio.to_thread(browser.list_dir, card["mount_point"], path)
    except ValueError as exc:
        return err("INVALID_PATH", str(exc))
    except OSError as exc:
        return err("VOLUME_UNREADABLE", f"lecture impossible : {exc.strerror or exc}")

    files = [e for e in listing["entries"] if not e["is_dir"]]
    await _flag_imported(volume_uuid, files)
    return ok(listing)


@router.post("/{volume_uuid}/eject")
async def eject(volume_uuid: str) -> dict[str, Any]:
    """Safely unmount/eject a connected volume (diskutil eject). Does not erase anything."""
    card = disk_watcher.find(volume_uuid)
    if card is None:
        return err("CARD_NOT_FOUND", "support non connecté")
    if ingest.is_volume_busy(volume_uuid, Path(card["mount_point"])):
        return err("IMPORT_IN_PROGRESS", "un import utilise ce support : attends la fin ou annule-le")
    proc = await asyncio.create_subprocess_exec(
        "diskutil", "eject", card["mount_point"],
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    _, stderr = await proc.communicate()
    if proc.returncode != 0:
        return err("EJECT_FAILED", stderr.decode(errors="ignore")[:200] or "éjection impossible")
    return ok({"ejected": True})


@router.post("/{volume_uuid}/detect")
async def detect(volume_uuid: str) -> dict[str, Any]:
    from app.services.detection import DetectionService

    det = DetectionService()
    result = await det.detect(volume_uuid)
    return ok(result.model_dump(mode="json"))
