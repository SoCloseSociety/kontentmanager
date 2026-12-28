"""Library API: browse ingested files, search, bulk operations."""

from __future__ import annotations

import asyncio
import mimetypes
from pathlib import Path
from typing import Any, Literal

from fastapi import APIRouter, Query
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlalchemy import func, or_, select

from app.api.ingest import backup_root_error
from app.api.schemas import FileOut, err, ok
from app.core import config as config_mod
from app.db.models import FileCopy, IngestedFile
from app.db.session import get_session
from app.services import formats, integrity, library_places, manifest, second_copy
from app.services.library_ops import reassign_files

router = APIRouter(prefix="/api/library", tags=["library"])


class ReassignRequest(BaseModel):
    file_ids: list[str]
    project_id: str


class RevealRequest(BaseModel):
    file_id: str


class OpenFolderRequest(BaseModel):
    path: str


class BackupRequest(BaseModel):
    project_id: str
    destination_root: str


class CheckRequest(BaseModel):
    project_id: str | None = None


class ManifestRequest(BaseModel):
    project_id: str


@router.get("/files")
async def list_files(
    project_id: str | None = None,
    category: str | None = None,
    search: str | None = None,
    sort: Literal["import", "capture"] = "import",
    limit: int = Query(default=200, ge=1, le=1000),
    offset: int = Query(default=0, ge=0),
) -> dict[str, Any]:
    async with get_session() as s:
        stmt = select(IngestedFile)
        if project_id:
            stmt = stmt.where(IngestedFile.project_id == project_id)
        if category:
            stmt = stmt.where(IngestedFile.file_category == category)
        if search:
            # autoescape: "_" is a LIKE wildcard and appears in nearly every camera file name.
            stmt = stmt.where(
                or_(
                    IngestedFile.original_name.icontains(search, autoescape=True),
                    IngestedFile.camera_model.icontains(search, autoescape=True),
                )
            )
        # id breaks ties so pages never overlap (a whole import can share the same second).
        when = (
            # Capture dates are local, import dates UTC: undated files must fall on the day the UI shows.
            func.coalesce(IngestedFile.capture_date, func.datetime(IngestedFile.ingested_at, "localtime"))
            if sort == "capture"
            else IngestedFile.ingested_at
        )
        stmt = stmt.order_by(when.desc(), IngestedFile.id.desc()).limit(limit).offset(offset)
        rows = (await s.execute(stmt)).scalars().all()
        out = []
        for r in rows:
            item = FileOut.model_validate(r, from_attributes=True)
            if r.file_category == "video":
                item.recommended_preset = formats.recommended_compression(r.camera_make, r.camera_model, None)
            out.append(item.model_dump(mode="json"))
        return ok(out)


@router.get("/stats")
async def stats(project_id: str | None = None) -> dict[str, Any]:
    """Counts and total size for the current filter, so the UI can show a real summary header."""
    async with get_session() as s:
        base = select(func.count(), func.coalesce(func.sum(IngestedFile.size_bytes), 0))
        if project_id:
            base = base.where(IngestedFile.project_id == project_id)
        count, total = (await s.execute(base)).one()

        cat_stmt = select(IngestedFile.file_category, func.count()).group_by(IngestedFile.file_category)
        if project_id:
            cat_stmt = cat_stmt.where(IngestedFile.project_id == project_id)
        by_category = {k or "other": v for k, v in (await s.execute(cat_stmt)).all()}
    return ok({"count": count, "total_bytes": int(total), "by_category": by_category})


async def _places() -> list[dict[str, object]]:
    async with get_session() as s:
        rows = (await s.execute(select(IngestedFile.dest_path, IngestedFile.size_bytes))).all()
    root = Path(config_mod.load().library_root)
    return await asyncio.to_thread(library_places.group_by_root, [(p, n) for p, n in rows], root)


@router.get("/places")
async def places() -> dict[str, Any]:
    """The folders holding the library, one per disk, so the user always knows where the files are."""
    return ok({"library_root": config_mod.load().library_root, "places": await _places()})


@router.post("/open-folder")
async def open_folder(req: OpenFolderRequest) -> dict[str, Any]:
    """Open a library folder in Finder. Only folders listed by GET /places, never an arbitrary path."""
    known = {config_mod.load().library_root, *(str(p["path"]) for p in await _places())}
    if req.path not in known:
        return err("INVALID_PATH", "ce dossier ne fait pas partie de la librairie")
    if not Path(req.path).is_dir():
        return err("FOLDER_MISSING", "dossier introuvable : rebranche le disque, ou fais un premier import")
    await asyncio.create_subprocess_exec("open", req.path)
    return ok({"opened": req.path})


@router.post("/reveal")
async def reveal(req: RevealRequest) -> dict[str, Any]:
    """Reveal a file in Finder so the user can see exactly where it lives on disk."""
    async with get_session() as s:
        row = await s.get(IngestedFile, req.file_id)
    if row is None:
        return err("FILE_NOT_FOUND", "fichier introuvable")
    if not Path(row.dest_path).exists():
        return err("FILE_MISSING_ON_DISK", "fichier absent du disque")
    await asyncio.create_subprocess_exec("open", "-R", row.dest_path)
    return ok({"revealed": row.dest_path})


@router.post("/reassign")
async def reassign(req: ReassignRequest) -> dict[str, Any]:
    if not req.file_ids:
        return ok({"moved": 0, "skipped": 0, "failed": 0})
    return ok(await reassign_files(req.file_ids, req.project_id))


@router.get("/media/{file_id}", response_model=None)
async def media(file_id: str) -> FileResponse | dict[str, Any]:
    """Stream an ingested file (image/video/audio) so the UI can preview it. Starlette's FileResponse
    honours HTTP Range requests, which is what lets a <video> element seek."""
    async with get_session() as s:
        row = await s.get(IngestedFile, file_id)
    if row is None:
        return err("FILE_NOT_FOUND", "fichier introuvable")
    path = Path(row.dest_path)
    if not path.exists():
        return err("FILE_MISSING_ON_DISK", "fichier absent du disque")
    media_type = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
    return FileResponse(path, media_type=media_type, filename=path.name)


@router.get("/projects")
async def project_cards() -> dict[str, Any]:
    """Per project: files, bytes, files with a second copy and a few pictures for its cover."""
    protected = (
        select(FileCopy.file_id).where(FileCopy.healthy == 1).distinct().subquery()
    )
    totals = (
        select(
            IngestedFile.project_id,
            func.count(IngestedFile.id),
            func.coalesce(func.sum(IngestedFile.size_bytes), 0),
            func.count(protected.c.file_id),
        )
        .outerjoin(protected, protected.c.file_id == IngestedFile.id)
        .group_by(IngestedFile.project_id)
    )
    rank = (
        func.row_number()
        .over(partition_by=IngestedFile.project_id, order_by=IngestedFile.ingested_at.desc())
        .label("rank")
    )
    pictures = (
        select(IngestedFile.id, IngestedFile.project_id, rank)
        .where(IngestedFile.file_category.in_(("video", "photo", "raw")))
        .subquery()
    )
    async with get_session() as s:
        rows = (await s.execute(totals)).all()
        covers: dict[str, list[str]] = {}
        for file_id, project_id in (
            await s.execute(select(pictures.c.id, pictures.c.project_id).where(pictures.c.rank <= 4))
        ).all():
            covers.setdefault(project_id, []).append(file_id)
    return ok(
        [
            {"project_id": pid, "files": n, "bytes": size, "protected": safe, "covers": covers.get(pid, [])}
            for pid, n, size, safe in rows
        ]
    )


@router.get("/protection")
async def protection(project_id: str | None = None) -> dict[str, Any]:
    """Second copies held by a project (or everything) and the outcome of the last integrity check."""
    counts = await second_copy.protection(project_id)
    return ok({**counts, "last_check": await integrity.last_check(project_id)})


@router.post("/backup")
async def backup(req: BackupRequest) -> dict[str, Any]:
    """Copy to another disk whatever the project lacks there. Background; follow it with GET /backup."""
    async with get_session() as s:
        paths = (
            await s.execute(select(IngestedFile.dest_path).where(IngestedFile.project_id == req.project_id))
        ).scalars().all()
    if not paths:
        return err("PROJECT_EMPTY", "ce projet ne contient aucun fichier")
    root = Path(req.destination_root)
    problem = backup_root_error(root, *{Path(p).parent for p in paths})
    if problem is not None:
        return problem
    return ok((await second_copy.start(req.project_id, root)).to_dict())


@router.get("/backup")
async def backup_runs() -> dict[str, Any]:
    return ok(second_copy.list_runs())


@router.post("/backup/{run_id}/cancel")
async def cancel_backup(run_id: str) -> dict[str, Any]:
    """Stops after the current clip. What is already copied is kept, a new run does the rest."""
    return ok({"cancelling": second_copy.cancel(run_id)})


@router.post("/check")
async def start_check(req: CheckRequest) -> dict[str, Any]:
    """Re-read every file and compare it with its import hash. Read-only; follow it with GET /check."""
    return ok(integrity.start(req.project_id).to_dict())


@router.get("/check")
async def check_state() -> dict[str, Any]:
    return ok(integrity.current())


@router.post("/check/repair")
async def repair() -> dict[str, Any]:
    """Restore the damaged library files found by the last check from their second copies."""
    return ok(integrity.start_repair().to_dict())


@router.post("/check/cancel")
async def cancel_check() -> dict[str, Any]:
    return ok({"cancelling": integrity.cancel()})


@router.post("/manifest")
async def export_manifest(req: ManifestRequest) -> dict[str, Any]:
    """Write an ASC MHL generation and a CSV listing into the project folder, then show it in Finder."""
    result = await manifest.export_project(req.project_id)
    await asyncio.create_subprocess_exec("open", "-R", str(Path(result["folders"][0]) / "ascmhl"))
    return ok(result)
