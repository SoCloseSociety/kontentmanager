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
import subprocess
from pathlib import Path

from app.core import binaries, paths
from app.core.logger import logger

THUMB_SIZE = 360
CHUNK = 1024 * 1024


class ThumbnailEngine:
    def __init__(self, workers: int = 4) -> None:
        self._sem = asyncio.Semaphore(workers)

    def cached_path(self, content_hash: str) -> Path:
        bucket = content_hash[:2]
        folder = paths.thumbs_dir() / bucket
        folder.mkdir(parents=True, exist_ok=True)
        return folder / f"{content_hash}.png"

    async def generate(self, source: Path, content_hash: str, category: str) -> Path | None:
        cached = self.cached_path(content_hash)
        if cached.exists():
            return cached
        async with self._sem:
            try:
                if category == "photo":
                    await asyncio.to_thread(_thumb_photo, source, cached)
                elif category == "raw":
                    await asyncio.to_thread(_thumb_raw, source, cached)
                elif category == "video":
                    await _thumb_video(source, cached)
                elif category == "audio":
                    await _thumb_audio(source, cached)
                else:
                    return None
            except Exception as exc:
                logger.warning("Thumbnail failed for {} ({}): {}", source, category, exc)
                return None
        return cached if cached.exists() else None


def _thumb_photo(src: Path, dest: Path) -> None:
    from PIL import Image

    try:
        from pillow_heif import register_heif_opener

        register_heif_opener()
    except ImportError:
        pass
    with Image.open(src) as opened:
        im = opened.convert("RGB") if opened.mode not in ("RGB", "RGBA") else opened
        im.thumbnail((THUMB_SIZE, THUMB_SIZE))
        im.save(dest, format="PNG", optimize=True)


def _thumb_raw(src: Path, dest: Path) -> None:
    from PIL import Image

    try:
        import rawpy

        with rawpy.imread(str(src)) as raw:
            thumb = raw.extract_thumb()
            im: Image.Image
            if thumb.format == rawpy.ThumbFormat.JPEG:  # type: ignore[attr-defined]
                im = Image.open(io.BytesIO(thumb.data))
            else:
                im = Image.fromarray(thumb.data)  # type: ignore[arg-type]
            im.thumbnail((THUMB_SIZE, THUMB_SIZE))
            im.save(dest, format="PNG")
            return
    except Exception as exc:
        logger.debug("rawpy thumb failed for {}: {}", src, exc)

    # Fallback: exiftool preview extraction.
    try:
        out = subprocess.run(
            [binaries.resolve("exiftool"), "-b", "-PreviewImage", str(src)],
            check=False,
            capture_output=True,
        )
        if out.returncode == 0 and out.stdout:
            im = Image.open(io.BytesIO(out.stdout))
            im.thumbnail((THUMB_SIZE, THUMB_SIZE))
            im.save(dest, format="PNG")
    except FileNotFoundError:
        pass


async def _thumb_video(src: Path, dest: Path) -> None:
    probe = await asyncio.create_subprocess_exec(
        binaries.resolve("ffprobe"), "-v", "error", "-show_entries", "format=duration",
        "-of", "default=nw=1:nk=1", str(src),
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    out, _ = await probe.communicate()
    duration = 0.0
    try:
        duration = float(out.decode().strip())
    except (TypeError, ValueError):
        duration = 0.0
    ts = max(0.1, duration * 0.1)
    proc = await asyncio.create_subprocess_exec(
        binaries.resolve("ffmpeg"), "-y", "-ss", f"{ts:.2f}", "-i", str(src),
        "-frames:v", "1", "-vf", f"scale={THUMB_SIZE}:-1", str(dest),
        stdout=asyncio.subprocess.DEVNULL,
        stderr=asyncio.subprocess.DEVNULL,
    )
    await proc.wait()


async def _thumb_audio(src: Path, dest: Path) -> None:
    proc = await asyncio.create_subprocess_exec(
        binaries.resolve("ffmpeg"), "-y", "-i", str(src),
        "-filter_complex", f"showwavespic=s={THUMB_SIZE}x{THUMB_SIZE // 3}:colors=#8b5cf6",
        "-frames:v", "1", str(dest),
        stdout=asyncio.subprocess.DEVNULL,
        stderr=asyncio.subprocess.DEVNULL,
    )
    await proc.wait()


thumbnail_engine = ThumbnailEngine()
