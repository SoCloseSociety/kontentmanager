"""Thumbnail API: returns cached PNG (generating on demand if missing)."""

from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse

from app.db.models import IngestedFile
from app.db.session import get_session
from app.services.thumbnail import thumbnail_engine

router = APIRouter(prefix="/api/thumbnails", tags=["thumbnails"])


@router.get("/{file_id}")
async def get_thumbnail(file_id: str) -> FileResponse:
    async with get_session() as s:
        row = await s.get(IngestedFile, file_id)
        if row is None:
            raise HTTPException(status_code=404, detail="fichier introuvable")
    if row.file_category not in ("photo", "raw", "video", "audio"):
        raise HTTPException(status_code=404, detail="no thumbnail for this type")
    cached = thumbnail_engine.cached_path(row.content_hash)
    if not cached.exists():
        generated = await thumbnail_engine.generate(Path(row.dest_path), row.content_hash, row.file_category)
        if generated is None:
            raise HTTPException(status_code=404, detail="thumb not available")
    return FileResponse(cached, media_type="image/png")
