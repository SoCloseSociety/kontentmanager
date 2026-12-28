"""Where the library physically lives: one entry per library folder holding imported files."""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Iterable
from dataclasses import asdict, dataclass
from pathlib import Path

VOLUMES = Path("/Volumes")
# root / client / project / day / device / file
_DEPTH = 4


@dataclass(slots=True)
class Place:
    path: str
    label: str
    kind: str  # "internal" | "external"
    count: int
    bytes: int
    online: bool
    # Files the library lists here but that are gone from a connected disk.
    missing: int


def volume_label(path: Path) -> str | None:
    """Name of the removable disk holding this path, None on the Mac itself."""
    return path.parts[2] if len(path.parts) > 2 and path.is_relative_to(VOLUMES) else None


def group_by_root(files: Iterable[tuple[str, int]], library_root: Path) -> list[dict[str, object]]:
    """Fold (dest_path, size) rows into the folders to open to find them, biggest first."""
    held: dict[str, list[tuple[str, int]]] = defaultdict(list)
    root = str(library_root)
    for dest, size in files:
        parents = Path(dest).parents
        # Elsewhere: another disk, or a library folder used before it was changed in Settings.
        home = root if dest.startswith(f"{root}/") else str(parents[_DEPTH] if len(parents) > _DEPTH + 1 else parents[0])
        held[home].append((dest, size))
    places = [_place(path, rows) for path, rows in held.items()]
    places.sort(key=lambda p: p.bytes, reverse=True)
    return [asdict(p) for p in places]


def _place(path: str, rows: list[tuple[str, int]]) -> Place:
    folder = Path(path)
    label = volume_label(folder)
    mounted = label is None or (VOLUMES / label).is_dir()
    return Place(
        path=path,
        label=label or "Ce Mac",
        kind="external" if label else "internal",
        count=len(rows),
        bytes=sum(size for _, size in rows),
        online=folder.is_dir(),
        missing=sum(1 for dest, _ in rows if not Path(dest).exists()) if mounted else 0,
    )
