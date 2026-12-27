"""Source deletion safety: containment + hash + a live copy tracked in the library."""

from __future__ import annotations

from pathlib import Path

import pytest
from app.db.models import IngestedFile, Project
from app.db.session import get_session, init_db
from app.services.hasher import full_hash
from app.services.source_cleaner import clear_sources


async def _track(dest: Path, content_hash: str) -> None:
    await init_db()
    async with get_session() as s:
        s.add(Project(id="prj_c", name="C", slug="c"))
        await s.flush()
        s.add(
            IngestedFile(
                id="fil_c", content_hash=content_hash, partial_hash="p", size_bytes=dest.stat().st_size,
                original_name=dest.name, dest_path=str(dest), project_id="prj_c", file_category="video",
            )
        )
        await s.commit()


@pytest.mark.asyncio
async def test_deletes_inside_volume_with_matching_hash(tmp_path: Path) -> None:
    vol = tmp_path / "card"
    vol.mkdir()
    f = vol / "clip.mp4"
    f.write_bytes(b"payload" * 1000)
    h = await full_hash(f)
    copy = tmp_path / "lib.mp4"
    copy.write_bytes(f.read_bytes())
    await _track(copy, h)
    res = await clear_sources([(f, h)], allowed_roots=[vol])
    assert res == {"deleted": 1, "skipped": 0, "failed": 0}
    assert not f.exists()


@pytest.mark.asyncio
async def test_refuses_path_outside_allowed_roots(tmp_path: Path) -> None:
    vol = tmp_path / "card"
    vol.mkdir()
    outside = tmp_path / "secret.txt"
    outside.write_bytes(b"do not touch")
    h = await full_hash(outside)
    # Correct hash, but the path is not under any mounted volume: must be refused, not deleted.
    res = await clear_sources([(outside, h)], allowed_roots=[vol])
    assert res["deleted"] == 0
    assert res["skipped"] == 1
    assert outside.exists()


@pytest.mark.asyncio
async def test_refuses_hash_mismatch(tmp_path: Path) -> None:
    vol = tmp_path / "card"
    vol.mkdir()
    f = vol / "clip.mp4"
    f.write_bytes(b"payload")
    res = await clear_sources([(f, "deadbeef")], allowed_roots=[vol])
    assert res["deleted"] == 0
    assert res["skipped"] == 1
    assert f.exists()


@pytest.mark.asyncio
async def test_refuses_when_library_copy_is_gone_or_is_the_source_itself(tmp_path: Path) -> None:
    vol = tmp_path / "card"
    vol.mkdir()
    f = vol / "clip.mp4"
    f.write_bytes(b"only copy")
    h = await full_hash(f)
    await init_db()
    assert (await clear_sources([(f, h)], allowed_roots=[vol]))["deleted"] == 0  # never imported
    await _track(f, h)  # the tracked "copy" is the card file itself
    assert (await clear_sources([(f, h)], allowed_roots=[vol]))["deleted"] == 0
    assert f.exists()
