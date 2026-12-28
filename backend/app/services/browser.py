"""Browse the raw contents of a mounted volume: folders, media, documents, everything.

This is deliberately broader than the scanner, which filters to ingestable media. The browser shows
the user exactly what is on the card/USB/SSD so they can inspect and decide before importing. It is
read-only and refuses to leave the volume's mount point.
"""

from __future__ import annotations

import os
import unicodedata
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

from app.services import formats


def _rel(full: Path, root: Path) -> str:
    """Volume-relative path, NFC-normalised to match the scanner so selections round-trip to import
    even when the filesystem exposes accented names in NFD (common on macOS)."""
    return unicodedata.normalize("NFC", str(full.resolve().relative_to(root)))

# Documents and common non-media files we still want to surface (the scanner ignores these).
_DOC_EXT = {
    ".pdf", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".txt", ".rtf", ".md",
    ".csv", ".json", ".xml", ".key", ".pages", ".numbers", ".odt", ".epub",
}
_ARCHIVE_EXT = {".zip", ".rar", ".7z", ".tar", ".gz", ".dmg", ".iso"}


@dataclass(slots=True)
class Entry:
    name: str
    rel_path: str
    is_dir: bool
    size_bytes: int
    kind: str  # folder | video | photo | raw | audio | sidecar | document | archive | other
    ext: str | None
    mtime: float
    child_count: int | None  # for folders, immediate children count (None if unknown)


def _kind_for(path: Path, ext: str) -> str:
    cat = formats.categorize(ext)
    if cat is not None:
        return cat
    if ext in _DOC_EXT:
        return "document"
    if ext in _ARCHIVE_EXT:
        return "archive"
    return "other"


def resolve_within(mount_point: str, subpath: str) -> Path:
    """Resolve mount_point/subpath and ensure the result stays inside the mount (no ../ escape)."""
    root = Path(mount_point).resolve()
    target = (root / subpath).resolve() if subpath else root
    if target != root and root not in target.parents:
        raise ValueError("chemin hors du support")
    return target


_GALLERY_KINDS = ("photo", "raw", "video", "audio")


def list_media(mount_point: str, subpath: str = "", recursive: bool = True, limit: int = 2000) -> dict[str, Any]:
    """Flat list of viewable media under a folder, for a gallery view before import."""
    root = Path(mount_point).resolve()
    target = resolve_within(mount_point, subpath)
    if not target.is_dir():
        raise ValueError("ce n'est pas un dossier")

    entries: list[dict[str, object]] = []
    truncated = False
    walker = os.walk(target) if recursive else [(str(target), [], [e.name for e in os.scandir(target)])]
    for dirpath, dirnames, filenames in walker:
        dirnames[:] = [d for d in dirnames if d not in formats.IGNORED_NAMES and not d.startswith("._")]
        for name in filenames:
            if name.startswith("._") or name in formats.IGNORED_NAMES:
                continue
            ext = Path(name).suffix.lower()
            kind = _kind_for(Path(name), ext)
            if kind not in _GALLERY_KINDS:
                continue
            full = Path(dirpath) / name
            try:
                st = full.stat()
                rel = _rel(full, root)  # ValueError if a symlink resolved outside the volume
            except (OSError, ValueError):
                continue
            if not st.st_size:
                continue
            entries.append(
                {"name": name, "rel_path": rel, "kind": kind, "size_bytes": st.st_size, "mtime": st.st_mtime}
            )
            if len(entries) >= limit:
                truncated = True
                break
        if truncated:
            break

    entries.sort(key=lambda e: str(e["rel_path"]).lower())
    return {"path": "" if target == root else str(target.relative_to(root)), "entries": entries, "truncated": truncated}


def list_dir(mount_point: str, subpath: str = "") -> dict[str, Any]:
    root = Path(mount_point).resolve()
    target = resolve_within(mount_point, subpath)
    if not target.is_dir():
        raise ValueError("ce n'est pas un dossier")

    entries: list[Entry] = []
    with os.scandir(target) as it:
        for de in it:
            name = de.name
            if name.startswith("._") or name in formats.IGNORED_NAMES:
                continue
            try:
                st = de.stat()
                is_dir = de.is_dir()
                rel_path = _rel(Path(de.path), root)
            except (OSError, ValueError):
                # ValueError: a symlink leading out of the volume. Hide it, not the whole folder.
                continue
            ext = "" if is_dir else Path(name).suffix.lower()
            child_count: int | None = None
            if is_dir:
                try:
                    with os.scandir(de.path) as sub:
                        child_count = sum(1 for _ in sub)
                except OSError:
                    child_count = None
            entries.append(
                Entry(
                    name=name,
                    rel_path=rel_path,
                    is_dir=is_dir,
                    size_bytes=0 if is_dir else st.st_size,
                    kind="folder" if is_dir else _kind_for(Path(de.path), ext),
                    ext=ext or None,
                    mtime=st.st_mtime,
                    child_count=child_count,
                )
            )

    # Folders first, then by name, so the listing reads like Finder.
    entries.sort(key=lambda e: (not e.is_dir, e.name.lower()))
    rel = "" if target == root else str(target.relative_to(root))
    return {
        "path": rel,
        "parent": "" if not rel else str(Path(rel).parent) if str(Path(rel).parent) != "." else "",
        "entries": [asdict(e) for e in entries],
    }
