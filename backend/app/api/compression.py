"""Compression API: enqueue, list, pause/resume."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Query
from pydantic import BaseModel
from sqlalchemy import select

from app.api.schemas import err, ok
from app.db.models import CompressionJob, IngestedFile
from app.db.session import get_session
from app.services.compression import compression_service

router = APIRouter(prefix="/api/compression", tags=["compression"])


class EnqueueVideo(BaseModel):
    file_id: str
    preset: str = "balanced"


@router.get("/jobs")
async def list_jobs(status: str | None = None, limit: int = Query(default=100, ge=1, le=500)) -> dict[str, Any]:
    async with get_session() as s:
        stmt = (
            select(CompressionJob, IngestedFile.original_name)
            .outerjoin(IngestedFile, IngestedFile.id == CompressionJob.source_file_id)
            .order_by(CompressionJob.created_at.desc())
            .limit(limit)
        )
        if status:
            stmt = stmt.where(CompressionJob.status == status)
        rows = (await s.execute(stmt)).all()
        percent = compression_service.progress()
        return ok(
            [
                {
                    "id": r.id,
                    "source_file_id": r.source_file_id,
                    "source_name": name,
                    "percent": percent.get(r.id),
                    "job_type": r.job_type,
                    "preset": r.preset,
                    "status": r.status,
                    "priority": r.priority,
                    "size_before": r.size_before,
                    "size_after": r.size_after,
                    "error_message": r.error_message,
                }
                for r, name in rows
            ]
        )


@router.post("/video/h265")
async def enqueue_video(payload: EnqueueVideo) -> dict[str, Any]:
    try:
        job_id = await compression_service.enqueue_h264_to_h265(payload.file_id, payload.preset)
    except ValueError as exc:
        return err("CANNOT_COMPRESS", str(exc))
    return ok({"job_id": job_id})


@router.post("/jobs/{job_id}/cancel")
async def cancel_job(job_id: str) -> dict[str, Any]:
    if not await compression_service.cancel(job_id):
        return err("CANNOT_CANCEL", "ce job n'est plus en attente")
    return ok({"cancelled": True})


@router.get("/status")
async def status() -> dict[str, Any]:
    return ok({"paused": compression_service.paused})


@router.post("/pause")
async def pause() -> dict[str, Any]:
    compression_service.pause()
    return ok({"paused": True})


@router.post("/resume")
async def resume() -> dict[str, Any]:
    compression_service.resume()
    return ok({"paused": False})
