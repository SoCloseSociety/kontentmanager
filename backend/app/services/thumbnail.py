"""Thumbnail engine. Caches by content_hash. Queue bounded to 4 workers.

Strategies per category:
- photo: PIL + pillow-heif for HEIC.
- raw: rawpy.extract_thumb, fallback to exiftool -b -PreviewImage.
- video: ffmpeg frame at 10% of duration.
- audio: ffmpeg waveform PNG.

Output: PNG at 360px (2x retina for 180px logical).
"""

from __future__ import annotations

import asyncio
import io
import os
import subprocess
from pathlib import Path
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from PIL import Image

from app.core import binaries, paths
from app.core.logger import logger

THUMB_SIZE = 360
# A damaged clip can make ffmpeg spin forever; without a limit four of them block every thumbnail.
_TOOL_TIMEOUT_SEC = 45


class ThumbnailEngine:
    def __init__(self, workers: int = 4) -> None:
        self._sem = asyncio.Semaphore(workers)
        self._locks: dict[str, asyncio.Lock] = {}

    def cached_path(self, content_hash: str) -> Path:
        bucket = content_hash[:2]
        folder = paths.thumbs_dir() / bucket
        folder.mkdir(parents=True, exist_ok=True)
        return folder / f"{content_hash}.png"

    async def generate(self, source: Path, content_hash: str, category: str) -> Path | None:
        cached = self.cached_path(content_hash)
        if cached.exists():
            return cached
        lock = self._locks.setdefault(content_hash, asyncio.Lock())
        try:
            async with lock, self._sem:
                return await self._generate_locked(source, cached, category)
        finally:
            if not lock.locked():
                self._locks.pop(content_hash, None)

    async def _generate_locked(self, source: Path, cached: Path, category: str) -> Path | None:
        if cached.exists():
            return cached
        # Written aside then renamed: a crash or a failed ffmpeg must not leave a truncated PNG that
        # the cache would serve forever.
        tmp = cached.with_name(f"{cached.stem}.tmp.png")
        try:
            if category == "photo":
                await asyncio.to_thread(_thumb_photo, source, tmp)
            elif category == "raw":
                await asyncio.to_thread(_thumb_raw, source, tmp)
            elif category == "video":
                await _thumb_video(source, tmp)
            elif category == "audio":
                await _thumb_audio(source, tmp)
            if tmp.exists() and tmp.stat().st_size > 0:
                os.replace(tmp, cached)
                return cached
        except Exception as exc:
            logger.warning("Thumbnail failed for {} ({}): {}", source, category, exc)
        finally:
            tmp.unlink(missing_ok=True)
        return None


def _save_thumb(im: Image.Image, dest: Path) -> None:
    from PIL import ImageOps

    # Cameras store portrait shots sideways plus an EXIF flag; apply it or the thumbnail lies flat.
    upright = ImageOps.exif_transpose(im)
    if upright.mode not in ("RGB", "RGBA"):
        upright = upright.convert("RGB")
    upright.thumbnail((THUMB_SIZE, THUMB_SIZE))
    upright.save(dest, format="PNG")


async def _run_tool(*args: str) -> bytes:
    proc = await asyncio.create_subprocess_exec(
        *args,
        stdin=asyncio.subprocess.DEVNULL,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.DEVNULL,
    )
    try:
        out, _ = await asyncio.wait_for(proc.communicate(), timeout=_TOOL_TIMEOUT_SEC)
    except (TimeoutError, asyncio.CancelledError):
        proc.kill()
        await proc.wait()
        raise
    return out


def _thumb_photo(src: Path, dest: Path) -> None:
    from PIL import Image

    try:
        from pillow_heif import register_heif_opener

        register_heif_opener()
    except ImportError:
        pass
    with Image.open(src) as opened:
        # Lets the JPEG decoder skip most of a 20+ MP frame; other formats ignore it.
        opened.draft("RGB", (THUMB_SIZE * 2, THUMB_SIZE * 2))
        _save_thumb(opened, dest)


def _thumb_raw(src: Path, dest: Path) -> None:
    from PIL import Image

    try:
        import numpy as np
        import rawpy

        with rawpy.imread(str(src)) as raw:
            thumb = raw.extract_thumb()
            im: Image.Image
            if thumb.format == rawpy.ThumbFormat.JPEG:
                im = Image.open(io.BytesIO(thumb.data))
            else:
                im = Image.fromarray(np.asarray(thumb.data))
            _save_thumb(im, dest)
            return
    except Exception as exc:
        logger.debug("rawpy thumb failed for {}: {}", src, exc)

    # Fallback: exiftool preview extraction.
    try:
        out = subprocess.run(
            [binaries.resolve("exiftool"), "-b", "-PreviewImage", str(src)],
            check=False,
            capture_output=True,
            timeout=_TOOL_TIMEOUT_SEC,
        )
        if out.returncode == 0 and out.stdout:
            _save_thumb(Image.open(io.BytesIO(out.stdout)), dest)
    except FileNotFoundError:
        pass


async def _thumb_video(src: Path, dest: Path) -> None:
    duration = 0.0
    try:
        out = await _run_tool(
            binaries.resolve("ffprobe"), "-v", "error", "-show_entries", "format=duration",
            "-of", "default=nw=1:nk=1", str(src),
        )
        duration = float(out.decode().strip())
    except (OSError, ValueError):
        pass  # no ffprobe or no duration: take the first frame
    await _run_tool(
        binaries.resolve("ffmpeg"), "-y", "-v", "error", "-ss", f"{duration * 0.1:.2f}", "-i", str(src),
        "-frames:v", "1", "-vf", f"scale={THUMB_SIZE}:-1", str(dest),
    )


async def _thumb_audio(src: Path, dest: Path) -> None:
    await _run_tool(
        binaries.resolve("ffmpeg"), "-y", "-v", "error", "-i", str(src),
        "-filter_complex", f"showwavespic=s={THUMB_SIZE}x{THUMB_SIZE // 3}:colors=#8b5cf6",
        "-frames:v", "1", str(dest),
    )


thumbnail_engine = ThumbnailEngine()
