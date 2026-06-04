"""Library API: browse ingested files, search, bulk operations."""

from __future__ import annotations

import mimetypes
from pathlib import Path
from typing import Any

from fastapi import APIRouter
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlalchemy import func, or_, select

from app.api.schemas import FileOut, err, ok
from app.db.models import IngestedFile
from app.db.session import get_session
from app.services import formats
from app.services.library_ops import reassign_files

router = APIRouter(prefix="/api/library", tags=["library"])


class ReassignRequest(BaseModel):
    file_ids: list[str]
    project_id: str


class RevealRequest(BaseModel):
    file_id: str


@router.get("/files")
async def list_files(
    project_id: str | None = None,
    category: str | None = None,
    search: str | None = None,
    limit: int = 200,
    offset: int = 0,
) -> dict[str, Any]:
    async with get_session() as s:
        stmt = select(IngestedFile)
        if project_id:
            stmt = stmt.where(IngestedFile.project_id == project_id)
        if category:
            stmt = stmt.where(IngestedFile.file_category == category)
        if search:
            like = f"%{search}%"
            stmt = stmt.where(
                or_(IngestedFile.original_name.ilike(like), IngestedFile.camera_model.ilike(like))
            )
        stmt = stmt.order_by(IngestedFile.ingested_at.desc()).limit(limit).offset(offset)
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


@router.post("/reveal")
async def reveal(req: RevealRequest) -> dict[str, Any]:
    """Reveal a file in Finder so the user can see exactly where it lives on disk."""
    import asyncio

    async with get_session() as s:
        row = await s.get(IngestedFile, req.file_id)
    if row is None:
        return err("FILE_NOT_FOUND", "file not found")
    if not Path(row.dest_path).exists():
        return err("FILE_MISSING_ON_DISK", "file not found on disk")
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
        return err("FILE_NOT_FOUND", "file not found")
    path = Path(row.dest_path)
    if not path.exists():
        return err("FILE_MISSING_ON_DISK", "file not found on disk")
    media_type = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
    return FileResponse(path, media_type=media_type, filename=path.name)
