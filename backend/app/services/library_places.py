"""Where the library physically lives: one entry per disk holding imported files."""

from __future__ import annotations

import os
from collections import defaultdict
from collections.abc import Iterable
from dataclasses import asdict, dataclass
from pathlib import Path

VOLUMES = Path("/Volumes")


@dataclass(slots=True)
class Place:
    path: str
    label: str
    kind: str  # "internal" | "external"
    count: int
    bytes: int
    online: bool


def group_by_disk(files: Iterable[tuple[str, int]], library_root: Path) -> list[dict[str, object]]:
    """Fold (dest_path, size) rows into the folders to open to find them, biggest first."""
    totals: dict[str, list[int]] = defaultdict(lambda: [0, 0])
    strays: list[str] = []
    stray_bytes = 0
    root = str(library_root)
    volumes = f"{VOLUMES}/"
    for dest, size in files:
        if dest.startswith(f"{root}/"):
            key = root
        elif dest.startswith(volumes):
            disk = dest[len(volumes):].split("/", 1)[0]
            key = f"{volumes}{disk}/KontentManager"
            if not dest.startswith(f"{key}/"):
                key = f"{volumes}{disk}"
        else:
            strays.append(os.path.dirname(dest))
            stray_bytes += size
            continue
        totals[key][0] += 1
        totals[key][1] += size
    if strays:
        # Imported before the library folder was moved in Settings: still there, still counted.
        totals[os.path.commonpath(strays)] = [len(strays), stray_bytes]
    places = [_place(path, count, size) for path, (count, size) in totals.items()]
    places.sort(key=lambda p: p.bytes, reverse=True)
    return [asdict(p) for p in places]


def _place(path: str, count: int, size: int) -> Place:
    parts = Path(path).parts
    external = path.startswith(f"{VOLUMES}/")
    return Place(
        path=path,
        label=parts[2] if external else "Ce Mac",
        kind="external" if external else "internal",
        count=count,
        bytes=size,
        online=Path(path).is_dir(),
    )
