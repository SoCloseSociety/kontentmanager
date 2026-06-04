"""Compression service: H.265 video, RAW 7z archives, lossless/lossy audio.

Opt-in, non-destructive (see ADR 006). Thermal throttling pauses the queue if the Mac
is running hot (via `pmset -g therm`).
"""

from __future__ import annotations

import asyncio
import subprocess
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

from sqlalchemy import select

from app.core import binaries
from app.core.logger import logger
from app.db.models import CompressionJob, IngestedFile
from app.db.session import get_session
from app.services.events import bus
from app.utils.ids import new_id

H264_PRESETS = {
    "archive": ("slow", "22"),
    "balanced": ("medium", "24"),
    "aggressive": ("fast", "26"),
}

PROTECTED_CODECS = {"prores", "dnxhd", "dnxhr", "dvcpro", "avc_intra", "braw", "r3d"}


@dataclass(slots=True)
class JobReport:
    job_id: str
    status: str
    size_before: int
    size_after: int


class CompressionService:
    def __init__(self) -> None:
        self._running = False
        self._paused = False

    async def run_forever(self, idle_sleep: float = 3.0, busy_sleep: float = 0.5) -> None:
        """Background worker: drain the queue one job at a time. Started in the app lifespan so
        enqueued jobs actually run instead of sitting in 'queued' forever. Honors pause + thermal."""
        while True:
            try:
                handled = await self.run_queue_once()
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.exception("compression worker loop error: {}", exc)
                handled = 0
            await asyncio.sleep(busy_sleep if handled else idle_sleep)

    async def requeue_orphans(self) -> int:
        """At boot, a job left in 'running' means we crashed mid-compression. Reset it to 'queued'
        so it gets picked up again, otherwise it would be stuck forever (the queue only reads
        'queued' rows)."""
        async with get_session() as s:
            stmt = select(CompressionJob).where(CompressionJob.status == "running")
            rows = (await s.execute(stmt)).scalars().all()
            for r in rows:
                r.status = "queued"
                r.started_at = None
            if rows:
                await s.commit()
                logger.info("Requeued {} orphan compression jobs", len(rows))
            return len(rows)

    async def enqueue_h264_to_h265(self, file_id: str, preset: str = "balanced") -> str:
        async with get_session() as s:
            source = await s.get(IngestedFile, file_id)
            if source is None:
                raise ValueError("file not found")
            if source.protected or (source.codec and source.codec.lower() in PROTECTED_CODECS):
                raise ValueError("file is protected from compression")
            job = CompressionJob(
                id=new_id("job_"),
                source_file_id=file_id,
                job_type="video_h265",
                preset=preset,
                status="queued",
                size_before=source.size_bytes,
            )
            s.add(job)
            await s.commit()
            return job.id

    async def run_queue_once(self) -> int:
        """Process one ready job. Returns 1 if handled, 0 otherwise."""
        if self._paused:
            return 0
        if await asyncio.to_thread(_cpu_too_hot):
            logger.warning("CPU thermal pressure, pausing compression")
            return 0
        async with get_session() as s:
            stmt = select(CompressionJob).where(CompressionJob.status == "queued").order_by(
                CompressionJob.priority.desc(), CompressionJob.created_at
            ).limit(1)
            job = (await s.execute(stmt)).scalar_one_or_none()
            if job is None:
                return 0
            job.status = "running"
            job.started_at = datetime.utcnow()
            await s.commit()

        try:
            await self._execute(job.id)
        except Exception as exc:
            logger.exception("Compression job {} failed: {}", job.id, exc)
            async with get_session() as s:
                row = await s.get(CompressionJob, job.id)
                if row is not None:
                    row.status = "failed"
                    row.error_message = str(exc)[:400]
                    row.ended_at = datetime.utcnow()
                    await s.commit()
            return 1
        return 1

    async def _execute(self, job_id: str) -> None:
        async with get_session() as s:
            job = await s.get(CompressionJob, job_id)
            if job is None:
                return
            source = await s.get(IngestedFile, job.source_file_id)
            if source is None:
                raise ValueError("source file vanished")
            src_path = Path(source.dest_path)
            if not src_path.exists():
                raise FileNotFoundError(src_path)
            out_path = src_path.with_name(src_path.stem + ".h265.mp4")
            # Captured now so the indexed output inherits the original's shot metadata.
            meta: dict[str, object] = {
                "project_id": source.project_id,
                "camera_make": source.camera_make,
                "camera_model": source.camera_model,
                "capture_date": source.capture_date,
                "capture_tz_offset": source.capture_tz_offset,
                "duration_sec": source.duration_sec,
                "width": source.width,
                "height": source.height,
                "gps_lat": source.gps_lat,
                "gps_lng": source.gps_lng,
            }
            source_id = source.id

        preset = H264_PRESETS.get(job.preset or "balanced", H264_PRESETS["balanced"])
        proc = await asyncio.create_subprocess_exec(
            binaries.resolve("ffmpeg"), "-y", "-i", str(src_path),
            "-c:v", "libx265", "-preset", preset[0], "-crf", preset[1],
            "-c:a", "aac", "-b:a", "192k",
            "-movflags", "+faststart",
            str(out_path),
            stdout=asyncio.subprocess.DEVNULL,
            stderr=asyncio.subprocess.PIPE,
        )
        try:
            _, stderr = await proc.communicate()
        except asyncio.CancelledError:
            # Shutdown mid-encode: kill ffmpeg and drop the partial output so it cannot be mistaken
            # for a finished file or leak as an orphan process.
            proc.kill()
            await proc.wait()
            out_path.unlink(missing_ok=True)
            raise
        if proc.returncode != 0:
            out_path.unlink(missing_ok=True)
            raise RuntimeError(f"ffmpeg rc={proc.returncode}: {stderr.decode()[:400]}")

        size_after = out_path.stat().st_size
        await self._index_output(out_path, size_after, meta, source_id)
        async with get_session() as s:
            j = await s.get(CompressionJob, job_id)
            if j is not None:
                j.status = "completed"
                j.ended_at = datetime.utcnow()
                j.size_after = size_after
                await s.commit()
        await bus.publish(
            "compression.completed",
            {"job_id": job_id, "size_before": j.size_before if j else 0, "size_after": size_after},
        )

    async def _index_output(
        self, out_path: Path, size_bytes: int, meta: dict[str, object], source_id: str
    ) -> None:
        """Register the compressed file as a library item linked to its source, so it is visible and
        manageable like any other file. Upserts on dest_path so re-compression does not duplicate."""
        from app.services.hasher import full_hash, partial_hash

        content = await full_hash(out_path)
        partial, _ = await partial_hash(out_path)
        async with get_session() as s:
            existing = (
                await s.execute(select(IngestedFile).where(IngestedFile.dest_path == str(out_path)))
            ).scalar_one_or_none()
            if existing is not None:
                existing.content_hash = content
                existing.partial_hash = partial
                existing.size_bytes = size_bytes
                await s.commit()
                return
            s.add(
                IngestedFile(
                    id=new_id("fil_"),
                    content_hash=content,
                    partial_hash=partial,
                    size_bytes=size_bytes,
                    original_name=out_path.name,
                    dest_path=str(out_path),
                    project_id=meta["project_id"],
                    file_category="video",
                    codec="hevc",
                    camera_make=meta["camera_make"],
                    camera_model=meta["camera_model"],
                    capture_date=meta["capture_date"],
                    capture_tz_offset=meta["capture_tz_offset"],
                    duration_sec=meta["duration_sec"],
                    width=meta["width"],
                    height=meta["height"],
                    gps_lat=meta["gps_lat"],
                    gps_lng=meta["gps_lng"],
                    is_compressed=1,
                    compressed_from_id=source_id,
                )
            )
            await s.commit()

    def pause(self) -> None:
        self._paused = True

    def resume(self) -> None:
        self._paused = False


_THERMAL_PAUSE_BELOW = 80


def _cpu_too_hot() -> bool:
    """Return True if CPU thermal pressure is elevated. Best-effort via pmset.

    macOS reports CPU_Scheduler_Limit via `pmset -g therm`: 100 means the scheduler runs the CPU at
    full speed, lower means the OS is throttling to shed heat. We pause compression once it drops
    below 80 (any real throttling). When the value is missing (non-Mac, CI), assume healthy.
    """
    try:
        out = subprocess.run(["pmset", "-g", "therm"], check=False, capture_output=True, text=True, timeout=2)
    except (FileNotFoundError, subprocess.TimeoutExpired):
        return False
    if out.returncode != 0:
        return False
    for line in out.stdout.splitlines():
        if "CPU_Scheduler_Limit" in line:
            try:
                val = int(line.strip().split("=")[-1].strip().rstrip("%"))
                return val < _THERMAL_PAUSE_BELOW
            except (ValueError, IndexError):
                return False
    return False


compression_service = CompressionService()
