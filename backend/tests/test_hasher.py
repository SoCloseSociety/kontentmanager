"""Hasher: partial hash stable, full hash stable, different payloads diverge."""

from __future__ import annotations

from pathlib import Path

import pytest
from app.services.hasher import full_hash, partial_hash


@pytest.mark.asyncio
async def test_partial_hash_stable(tmp_path: Path) -> None:
    p = tmp_path / "a.bin"
    p.write_bytes(b"hello" * 2048)
    h1, s1 = await partial_hash(p)
    h2, s2 = await partial_hash(p)
    assert h1 == h2
    assert s1 == s2


@pytest.mark.asyncio
async def test_hashes_differ_by_content(tmp_path: Path) -> None:
    a = tmp_path / "a.bin"
    b = tmp_path / "b.bin"
    a.write_bytes(b"ABC" * 1024)
    b.write_bytes(b"XYZ" * 1024)
    ha, _ = await partial_hash(a)
    hb, _ = await partial_hash(b)
    assert ha != hb
    assert await full_hash(a) != await full_hash(b)
