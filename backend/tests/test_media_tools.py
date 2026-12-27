"""Real ffmpeg/exiftool runs: codec protection, verified compression, thumbnails."""

from __future__ import annotations

import shutil
import subprocess
from pathlib import Path

import pytest
from app.core import binaries
from app.db.models import CompressionJob, IngestedFile, Project
from app.db.session import get_session, init_db
from app.services import compression as compression_mod
from app.services.compression import CompressionService
from app.services.exif_reader import read_many
from app.services.thumbnail import ThumbnailEngine
from sqlalchemy import select

pytestmark = pytest.mark.skipif(
    not (binaries.find("ffmpeg") and binaries.find("ffprobe") and binaries.find("exiftool")),
    reason="ffmpeg/exiftool not installed",
)


@pytest.fixture(autouse=True)
def _cool_cpu(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(compression_mod, "_cpu_too_hot", lambda: False)


def _video(path: Path, *codec: str) -> Path:
    subprocess.run(
        [binaries.resolve("ffmpeg"), "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=320x240:d=2:r=25",
         "-f", "lavfi", "-i", "sine=d=2", "-f", "lavfi", "-i", "sine=f=880:d=2",
         "-map", "0", "-map", "1", "-map", "2", *codec, str(path)],
        check=True,
    )
    return path


async def _track(path: Path, fid: str = "fil_v") -> str:
    await init_db()
    async with get_session() as s:
        if await s.get(Project, "prj_v") is None:
            s.add(Project(id="prj_v", name="V", slug="v"))
            await s.flush()
        s.add(
            IngestedFile(
                id=fid, content_hash=fid, partial_hash=fid, size_bytes=path.stat().st_size,
                original_name=path.name, dest_path=str(path), project_id="prj_v", file_category="video",
            )
        )
        await s.commit()
    return fid


async def test_prores_is_detected_and_never_reencoded(tmp_path: Path) -> None:
    clip = _video(tmp_path / "master.mov", "-c:v", "prores_ks")
    assert (await read_many([clip]))[str(clip)].codec == "prores"
    fid = await _track(clip)  # row without codec, like those imported before codecs were recorded
    with pytest.raises(ValueError, match="protégé"):
        await CompressionService().enqueue_h264_to_h265(fid)


async def test_compression_is_verified_linked_and_non_destructive(tmp_path: Path) -> None:
    clip = _video(tmp_path / "C0001.mp4", "-c:v", "libx264", "-crf", "1")
    before = clip.read_bytes()
    unrelated = tmp_path / "C0001.h265.mp4"
    unrelated.write_bytes(b"made from another C0001")
    fid = await _track(clip)
    svc = CompressionService()
    job_id = await svc.enqueue_h264_to_h265(fid, "aggressive")
    assert await svc.enqueue_h264_to_h265(fid, "aggressive") == job_id  # double click, one job
    assert await svc.run_queue_once() == 1

    async with get_session() as s:
        job = await s.get(CompressionJob, job_id)
        assert job is not None and job.status == "completed", job and job.error_message
        out = await s.get(IngestedFile, job.output_file_id)
        assert out is not None and out.compressed_from_id == fid
    assert clip.read_bytes() == before
    assert unrelated.read_bytes() == b"made from another C0001"
    streams = subprocess.run(
        [binaries.resolve("ffprobe"), "-v", "error", "-show_entries", "stream=codec_name,codec_tag_string",
         "-of", "csv=p=0", out.dest_path], check=True, capture_output=True, text=True,
    ).stdout.split()
    assert streams[0] == "hevc,hvc1" and len(streams) == 3  # both audio tracks kept
    assert not list(tmp_path.glob("*.kmtmp"))
    with pytest.raises(ValueError, match="déjà"):
        await svc.enqueue_h264_to_h265(out.id)


async def test_failed_and_cancelled_jobs_leave_nothing_behind(tmp_path: Path) -> None:
    broken = tmp_path / "broken.mp4"
    broken.write_bytes(b"not a video" * 1000)
    clip = _video(tmp_path / "ok.mp4", "-c:v", "libx264")
    svc = CompressionService()
    first = await svc.enqueue_h264_to_h265(await _track(broken, "fil_b"))
    second = await svc.enqueue_h264_to_h265(await _track(clip, "fil_o"))
    assert await svc.cancel(second) is True
    assert await svc.run_queue_once() == 1
    assert await svc.run_queue_once() == 0
    async with get_session() as s:
        status = {j.id: j.status for j in (await s.execute(select(CompressionJob))).scalars()}
    assert status == {first: "failed", second: "cancelled"}
    assert {p.name for p in tmp_path.iterdir() if p.is_file()} == {"broken.mp4", "ok.mp4"}


async def test_thumbnails_are_upright_and_failures_are_not_cached(tmp_path: Path) -> None:
    from PIL import Image

    photo = tmp_path / "p.jpg"
    exif = Image.Exif()
    exif[0x0112] = 6  # rotate 90
    Image.new("RGB", (400, 200)).save(photo, exif=exif)
    engine = ThumbnailEngine()
    thumb = await engine.generate(photo, "aa1", "photo")
    assert thumb is not None
    with Image.open(thumb) as im:
        assert im.height > im.width

    bad = tmp_path / "bad.mp4"
    bad.write_bytes(b"junk")
    assert await engine.generate(bad, "bb1", "video") is None
    assert not engine.cached_path("bb1").exists()
    shutil.copy(_video(tmp_path / "good.mp4", "-c:v", "libx264"), bad)
    assert await engine.generate(bad, "bb1", "video") is not None
