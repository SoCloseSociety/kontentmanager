"""Scanner: recognizes a mock card, ignores .DS_Store, groups sidecars."""

from __future__ import annotations

from pathlib import Path

import pytest
from app.services.scanner import Scanner


@pytest.mark.asyncio
async def test_scan_groups_sidecar(tmp_path: Path) -> None:
    root = tmp_path / "volume"
    dcim = root / "DCIM" / "100CANON"
    dcim.mkdir(parents=True)
    (dcim / "IMG_0001.CR3").write_bytes(b"\x00" * 2048)
    (dcim / "IMG_0001.xmp").write_bytes(b"<xmp/>")
    (root / ".DS_Store").write_bytes(b"junk")

    result = await Scanner().scan(root, volume_uuid="test")
    names = {f.path.name for f in result.files}
    assert "IMG_0001.CR3" in names
    assert "IMG_0001.xmp" in names
    assert ".DS_Store" not in names
    assert {f.group_key for f in result.files} == {"DCIM/100CANON/IMG_0001"}
    assert {f.camera_structure for f in result.files} == {"canon"}


@pytest.mark.asyncio
async def test_scan_skips_symlinks(tmp_path: Path) -> None:
    """A symlink on the card must not be scanned (stat would follow it outside the volume)."""
    outside = tmp_path / "outside.mp4"
    outside.write_bytes(b"\x00" * 4096)
    root = tmp_path / "volume"
    root.mkdir()
    real = root / "real.mp4"
    real.write_bytes(b"\x00" * 4096)
    (root / "link.mp4").symlink_to(outside)  # points outside the volume

    result = await Scanner().scan(root, volume_uuid="test")
    names = {f.path.name for f in result.files}
    assert "real.mp4" in names
    assert "link.mp4" not in names
