"""Source deletion safety: the only file-removing path is doubly guarded (containment + hash)."""

from __future__ import annotations

from pathlib import Path

import pytest
from app.services.hasher import full_hash
from app.services.source_cleaner import clear_sources


@pytest.mark.asyncio
async def test_deletes_inside_volume_with_matching_hash(tmp_path: Path) -> None:
    vol = tmp_path / "card"
    vol.mkdir()
    f = vol / "clip.mp4"
    f.write_bytes(b"payload" * 1000)
    h = await full_hash(f)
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
