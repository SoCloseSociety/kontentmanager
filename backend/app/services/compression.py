"""Compression service: H.264 -> H.265 video, one job at a time.

Opt-in, non-destructive (see ADR 006): the original is never touched, and an output is only published
once its duration matches the source. Thermal throttling pauses the queue if the Mac is running hot
(via `pmset -g therm`).
"""

from __future__ import annotations

import asyncio
import json
import os
import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path

from sqlalchemy import select, update

from app.core import binaries
from app.core.logger import logger
from app.db.models import CompressionJob, FileCopy, IngestedFile
from app.db.session import get_session
from app.services import formats
from app.services.events import bus
from app.utils import fsnames
from app.utils.clock import utcnow
from app.utils.ids import new_id
from app.utils.keep_awake import keep_awake

H265_PRESETS = {
    "archive": ("slow", "22"),
    "balanced": ("medium", "24"),
    "aggressive": ("fast", "26"),
}

_ALREADY_EFFICIENT = {"hevc", "av1", "vp9"}
# Container rounding plus a trailing frame; anything beyond means a truncated encode.
_DURATION_TOLERANCE_SEC = 1.0


class JobCancelledError(Exception):
    """The user cancelled the running job."""


class CompressionService:
    def __init__(self) -> None:
        self._paused = False
        self._proc: asyncio.subprocess.Process | None = None
        self._current_job: str | None = None
        self._percent = 0.0
        self._cancel_requested = False

    @property
    def paused(self) -> bool:
        return self._paused

    def progress(self) -> dict[str, float]:
        """Percent done of the running job, keyed by job id."""
        return {self._current_job: round(self._percent, 1)} if self._current_job else {}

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
                raise ValueError("fichier introuvable")
            if preset not in H265_PRESETS:
                raise ValueError(f"preset inconnu : {preset}")
            path = Path(source.dest_path)
            if source.file_category != "video":
                raise ValueError("seules les vidéos peuvent être compressées")
            if source.is_compressed:
                raise ValueError("ce fichier est déjà une version compressée")
            if not path.exists():
                raise ValueError("fichier absent du disque")
            # Ask the file itself: rows imported before codecs were recorded have none, and a missing
            # codec must never read as "safe to re-encode".
            codec = (await _probe(path)).codec or (source.codec or "").lower()
            if (
                source.protected
                or codec in formats.INTERMEDIATE_CODECS
                or path.suffix.lower() in formats.UNCOMPRESSIBLE_EXT
            ):
                raise ValueError("fichier protégé : ce format ne doit pas être recompressé")
            if codec in _ALREADY_EFFICIENT:
                raise ValueError(f"déjà encodé en {codec}, aucun gain à attendre")
            pending = (
                await s.execute(
                    select(CompressionJob.id).where(
                        CompressionJob.source_file_id == file_id,
                        CompressionJob.status.in_(("queued", "running")),
                    )
                )
            ).scalars().first()
            if pending is not None:
                return pending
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
        stmt = select(CompressionJob).where(CompressionJob.status == "queued").order_by(
            CompressionJob.priority.desc(), CompressionJob.created_at
        ).limit(1)
        async with get_session() as s:
            if (await s.execute(stmt)).scalar_one_or_none() is None:
                return 0
        # Checked only when there is work: this spawns a process, and the loop ticks every 3 s.
        if await asyncio.to_thread(_cpu_too_hot):
            logger.warning("CPU thermal pressure, pausing compression")
            return 0
        async with get_session() as s:
            job = (await s.execute(stmt)).scalar_one_or_none()
            if job is None:
                return 0
            job.status = "running"
            job.started_at = utcnow()
            await s.commit()
        self._current_job = job.id
        self._percent = 0.0
        self._cancel_requested = False

        try:
            with keep_awake():
                await self._execute(job.id)
        except JobCancelledError:
            await self._close(job.id, "cancelled", None)
        except Exception as exc:
            logger.exception("Compression job {} failed: {}", job.id, exc)
            await self._close(job.id, "failed", str(exc)[:400])
            await bus.publish("compression.failed", {"job_id": job.id, "error": str(exc)[:200]})
        finally:
            self._current_job = None
        return 1

    async def _close(self, job_id: str, status: str, error: str | None) -> None:
        async with get_session() as s:
            row = await s.get(CompressionJob, job_id)
            if row is not None:
                row.status = status
                row.error_message = error
                row.ended_at = utcnow()
                await s.commit()

    async def cancel(self, job_id: str) -> bool:
        """Cancel a queued job, or stop the running one and drop its partial output."""
        if job_id == self._current_job:
            self._cancel_requested = True
            if self._proc is not None and self._proc.returncode is None:
                self._proc.kill()
            return True
        async with get_session() as s:
            row = await s.get(CompressionJob, job_id)
            if row is None or row.status != "queued":
                return False
            row.status = "cancelled"
            row.ended_at = utcnow()
            await s.commit()
            return True

    async def _execute(self, job_id: str) -> None:
        async with get_session() as s:
            job = await s.get(CompressionJob, job_id)
            if job is None:
                return
            source = await s.get(IngestedFile, job.source_file_id)
            if source is None:
                raise ValueError("fichier source introuvable en base")
            src_path = Path(source.dest_path)
            if not src_path.exists():
                raise FileNotFoundError(f"fichier source absent : {src_path.name}")
            previous = (
                await s.execute(
                    select(IngestedFile).where(
                        IngestedFile.compressed_from_id == source.id, IngestedFile.is_compressed == 1
                    )
                )
            ).scalars().first()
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

        # Re-running a job replaces its own earlier output; anything else gets a fresh name, so
        # C0001.MOV never overwrites the C0001.h265.mp4 made from C0001.MP4.
        out_path = (
            Path(previous.dest_path)
            if previous is not None
            else fsnames.reserve(src_path.parent, src_path.stem + ".h265.mp4")
        )
        tmp_path = out_path.with_name(out_path.name + ".kmtmp")
        try:
            await self._encode(src_path, tmp_path, job.preset or "balanced")
            size_after = tmp_path.stat().st_size
            size_before = src_path.stat().st_size
            if size_after >= size_before:
                raise RuntimeError("aucun gain : la version H.265 est plus lourde que l'original")
            os.replace(tmp_path, out_path)
            output_id = await self._index_output(out_path, size_after, meta, source_id)
        finally:
            tmp_path.unlink(missing_ok=True)
            fsnames.release([out_path])
        async with get_session() as s:
            j = await s.get(CompressionJob, job_id)
            if j is not None:
                j.status = "completed"
                j.ended_at = utcnow()
                j.size_after = size_after
                j.output_file_id = output_id
                await s.commit()
        await bus.publish(
            "compression.completed",
            {"job_id": job_id, "size_before": size_before, "size_after": size_after},
        )

    async def _encode(self, src: Path, out: Path, preset_name: str) -> None:
        speed, crf = H265_PRESETS.get(preset_name, H265_PRESETS["balanced"])
        source_info = await _probe(src)
        free = shutil.disk_usage(out.parent).free
        if free < src.stat().st_size:
            raise RuntimeError("espace disque insuffisant pour compresser ce fichier")
        proc = await asyncio.create_subprocess_exec(
            binaries.resolve("ffmpeg"), "-y", "-nostdin", "-hide_banner", "-v", "error",
            "-progress", "pipe:1", "-i", str(src),
            # Every audio track, not just the "best" one ffmpeg picks: multi-mic clips carry several.
            "-map", "0:v:0", "-map", "0:a?", "-map_metadata", "0",
            # hvc1 rather than the default hev1, otherwise QuickTime and Finder refuse to play it.
            "-c:v", "libx265", "-preset", speed, "-crf", crf, "-tag:v", "hvc1",
            "-c:a", "aac", "-b:a", "192k",
            "-movflags", "+faststart",
            "-f", "mp4", str(out),
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        self._proc = proc
        if self._cancel_requested:  # cancelled while the source was being probed
            proc.kill()
        try:
            _, stderr = await asyncio.gather(self._track(proc, source_info.duration), _drain(proc.stderr))
            await proc.wait()
        except asyncio.CancelledError:
            # Shutdown mid-encode: do not leave ffmpeg running after the app is gone.
            if proc.returncode is None:
                proc.kill()
            await proc.wait()
            raise
        finally:
            self._proc = None
        if self._cancel_requested:
            raise JobCancelledError
        if proc.returncode != 0:
            raise RuntimeError(f"ffmpeg rc={proc.returncode}: {stderr.decode(errors='ignore').strip()[-300:]}")
        result = await _probe(out)
        if (
            source_info.duration is not None
            and result.duration is not None
            and abs(source_info.duration - result.duration) > _DURATION_TOLERANCE_SEC
        ):
            raise RuntimeError(
                f"duree incoherente ({result.duration:.1f}s au lieu de {source_info.duration:.1f}s)"
            )

    async def _track(self, proc: asyncio.subprocess.Process, duration: float | None) -> None:
        assert proc.stdout is not None
        async for raw in proc.stdout:
            key, _, value = raw.decode(errors="ignore").strip().partition("=")
            if key == "out_time_us" and duration and value.isdigit():
                self._percent = min(99.0, int(value) / 1_000_000 / duration * 100)

    async def _index_output(
        self, out_path: Path, size_bytes: int, meta: dict[str, object], source_id: str
    ) -> str:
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
                # Second copies hold the previous encode.
                await s.execute(update(FileCopy).where(FileCopy.file_id == existing.id).values(healthy=0))
                await s.commit()
                return existing.id
            file_id = new_id("fil_")
            s.add(
                IngestedFile(
                    id=file_id,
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
            return file_id

    def pause(self) -> None:
        self._paused = True

    def resume(self) -> None:
        self._paused = False


@dataclass(slots=True)
class _MediaInfo:
    codec: str | None = None
    duration: float | None = None


async def _probe(path: Path) -> _MediaInfo:
    """Video codec and duration from ffprobe. Empty when ffprobe is missing or the file unreadable."""
    try:
        proc = await asyncio.create_subprocess_exec(
            binaries.resolve("ffprobe"), "-v", "error", "-select_streams", "v:0",
            "-show_entries", "stream=codec_name:format=duration", "-of", "json", str(path),
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.DEVNULL,
        )
        out, _ = await proc.communicate()
        data = json.loads(out or b"{}")
    except (OSError, ValueError):
        return _MediaInfo()
    streams = data.get("streams") or [{}]
    try:
        duration: float | None = float(data.get("format", {}).get("duration"))
    except (TypeError, ValueError):
        duration = None
    return _MediaInfo(codec=streams[0].get("codec_name"), duration=duration)


async def _drain(stream: asyncio.StreamReader | None) -> bytes:
    return await stream.read() if stream is not None else b""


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
