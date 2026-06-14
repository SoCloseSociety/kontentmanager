"""Copier: atomic rename + hash verification + orphan cleanup."""

from __future__ import annotations

from pathlib import Path

import pytest
from app.services.copier import Copier, CopyRequest, cleanup_orphan_tmps


@pytest.mark.asyncio
async def test_copy_verify_succeeds(tmp_path: Path) -> None:
    src = tmp_path / "src.bin"
    src.write_bytes(b"X" * (1024 * 1024 + 42))
    dest = tmp_path / "out" / "src.bin"
    [report] = await Copier().copy_many([CopyRequest(source=src, dest=dest)])
    assert dest.exists()
    assert report.size_bytes == src.stat().st_size


@pytest.mark.asyncio
async def test_orphan_cleanup(tmp_path: Path) -> None:
    (tmp_path / "a.kmtmp").write_bytes(b"junk")
    sub = tmp_path / "nested"
    sub.mkdir()
    (sub / "b.kmtmp").write_bytes(b"junk")
    removed = await cleanup_orphan_tmps(tmp_path)
    assert removed == 2


@pytest.mark.asyncio
async def test_orphan_cleanup_sweeps_multiple_roots(tmp_path: Path) -> None:
    """A crash mid-offload leaves a .kmtmp on the external drive too, not only the internal library."""
    library = tmp_path / "library"
    external = tmp_path / "external"
    library.mkdir()
    external.mkdir()
    (library / "a.kmtmp").write_bytes(b"junk")
    (external / "b.kmtmp").write_bytes(b"junk")
    # The same root passed twice (e.g. library == one of the destinations) must not double-count.
    removed = await cleanup_orphan_tmps(library, external, library)
    assert removed == 2
    assert not list(tmp_path.rglob("*.kmtmp"))
