"""Copier: atomic rename + hash verification + orphan cleanup."""

from __future__ import annotations

import asyncio
from pathlib import Path

import pytest
from app.core.errors import CopyVerificationError
from app.services import copier as copier_mod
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


async def test_cancellation_rolls_back_the_whole_group(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    a, b = tmp_path / "a.mp4", tmp_path / "a.xml"
    a.write_bytes(b"a" * 100)
    b.write_bytes(b"b" * 100)
    out = tmp_path / "out"
    copier = Copier()
    real = copier._copy_single

    async def second_is_cancelled(req: CopyRequest):  # type: ignore[no-untyped-def]
        if req.source == b:
            raise asyncio.CancelledError
        return await real(req)

    monkeypatch.setattr(copier, "_copy_single", second_is_cancelled)
    with pytest.raises(asyncio.CancelledError):
        await copier.copy_group([CopyRequest(a, out / "a.mp4"), CopyRequest(b, out / "a.xml")])
    assert list(out.iterdir()) == []


async def test_verification_mismatch_is_retried_once(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    src = tmp_path / "s.bin"
    src.write_bytes(b"data" * 100)
    real, calls = copier_mod._verify_on_disk, []

    def flaky(path: Path) -> str:
        calls.append(path)
        return "bad" if len(calls) == 1 else real(path)

    monkeypatch.setattr(copier_mod, "_verify_on_disk", flaky)
    [report] = await Copier().copy_group([CopyRequest(src, tmp_path / "out" / "s.bin")])
    assert len(calls) == 2 and report.dest.read_bytes() == src.read_bytes()

    monkeypatch.setattr(copier_mod, "_verify_on_disk", lambda _: "bad")
    with pytest.raises(CopyVerificationError):
        await Copier().copy_group([CopyRequest(src, tmp_path / "out" / "t.bin")])
    assert not (tmp_path / "out" / "t.bin").exists()
