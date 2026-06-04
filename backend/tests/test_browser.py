"""Volume browser: path safety and listing correctness."""

from __future__ import annotations

from pathlib import Path

import pytest
from app.services import browser


def test_resolve_within_blocks_escape(tmp_path: Path) -> None:
    mount = tmp_path / "VOL"
    (mount / "sub").mkdir(parents=True)
    # Inside is fine.
    assert browser.resolve_within(str(mount), "sub") == (mount / "sub").resolve()
    # Escaping the mount is refused.
    for evil in ("..", "../..", "../../etc/passwd", "/etc/passwd"):
        with pytest.raises(ValueError):
            browser.resolve_within(str(mount), evil)


def test_list_dir_categorises_and_skips_junk(tmp_path: Path) -> None:
    mount = tmp_path / "VOL"
    (mount / "DCIM").mkdir(parents=True)
    (mount / "DCIM" / "IMG_0001.JPG").write_bytes(b"x" * 100)
    (mount / "notes.pdf").write_bytes(b"%PDF" + b"x" * 50)
    (mount / "clip.mp4").write_bytes(b"x" * 200)
    (mount / ".DS_Store").write_bytes(b"junk")
    (mount / "._hidden").write_bytes(b"junk")

    listing = browser.list_dir(str(mount), "")
    by_name = {e["name"]: e for e in listing["entries"]}

    assert ".DS_Store" not in by_name and "._hidden" not in by_name
    assert by_name["DCIM"]["is_dir"] and by_name["DCIM"]["kind"] == "folder"
    assert by_name["DCIM"]["child_count"] == 1
    assert by_name["notes.pdf"]["kind"] == "document"
    assert by_name["clip.mp4"]["kind"] == "video"
    # Folders sort before files.
    assert listing["entries"][0]["is_dir"]


def test_list_media_recursive_filters_to_viewable(tmp_path: Path) -> None:
    mount = tmp_path / "VOL"
    (mount / "DCIM" / "100MSDCF").mkdir(parents=True)
    (mount / "DCIM" / "100MSDCF" / "DSC1.JPG").write_bytes(b"x" * 100)
    (mount / "DCIM" / "100MSDCF" / "CLIP1.MP4").write_bytes(b"x" * 200)
    (mount / "notes.pdf").write_bytes(b"%PDF" + b"x" * 50)  # document: excluded from gallery
    (mount / "empty.jpg").write_bytes(b"")  # zero-byte: skipped

    result = browser.list_media(str(mount), "", recursive=True)
    names = {e["name"] for e in result["entries"]}
    assert names == {"DSC1.JPG", "CLIP1.MP4"}
    assert result["truncated"] is False


def test_rel_paths_are_nfc_normalised(tmp_path: Path) -> None:
    # A name written in NFD (decomposed e + combining acute) must come back NFC so it matches the
    # scanner's NFC relative_path and is not silently dropped from a selected import.
    import unicodedata

    mount = tmp_path / "VOL"
    nfd_dir = "Vidéos"  # "Vidéos" decomposed
    (mount / nfd_dir).mkdir(parents=True)
    (mount / nfd_dir / "clíp.mp4").write_bytes(b"x" * 50)

    listing = browser.list_dir(str(mount), "")
    folder = next(e for e in listing["entries"] if e["is_dir"])
    assert folder["rel_path"] == unicodedata.normalize("NFC", folder["rel_path"])
    assert "́" not in folder["rel_path"]  # no standalone combining mark

    media = browser.list_media(str(mount), "", recursive=True)
    assert media["entries"]
    for e in media["entries"]:
        assert e["rel_path"] == unicodedata.normalize("NFC", e["rel_path"])


def test_list_media_respects_path_safety(tmp_path: Path) -> None:
    mount = tmp_path / "VOL"
    mount.mkdir()
    import pytest as _pytest

    with _pytest.raises(ValueError):
        browser.list_media(str(mount), "../..")


def test_list_dir_parent_navigation(tmp_path: Path) -> None:
    mount = tmp_path / "VOL"
    (mount / "DCIM" / "100MSDCF").mkdir(parents=True)
    listing = browser.list_dir(str(mount), "DCIM/100MSDCF")
    assert listing["path"] == "DCIM/100MSDCF"
    assert listing["parent"] == "DCIM"
