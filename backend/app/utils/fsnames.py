"""Collision-free destination names, shared by the import and the manual triage.

`exists()` alone is not enough: two cards from the same camera model imported in parallel into the
same project/date/device folder both hold a C0001.MP4, both see the name as free, and the second
rename would overwrite the first clip. Names handed out are therefore reserved in-process until the
caller has finished writing (the app is single-instance, so no cross-process lock is needed).
"""

from __future__ import annotations

from collections.abc import Iterable
from pathlib import Path

_MAX_SUFFIX = 100_000
_reserved: set[str] = set()


def _key(path: Path) -> str:
    # APFS and exFAT are case-insensitive by default.
    return str(path).casefold()


def _taken(path: Path) -> bool:
    return _key(path) in _reserved or path.exists()


def _with_suffix_index(name: str, index: int) -> str:
    if index == 0:
        return name
    p = Path(name)
    return f"{p.stem}_{index:03d}{p.suffix}"


def reserve_group(folder: Path, names: list[str]) -> list[Path]:
    """Reserve one free path per name, applying the SAME suffix to all of them.

    A shared suffix keeps a clip and its sidecars recognisable as a pair: renaming only the member
    that collides would leave IMG_1.xmp next to a different, older IMG_1.CR3.
    """
    for i in range(_MAX_SUFFIX):
        candidates = [folder / _with_suffix_index(n, i) for n in names]
        if len({_key(c) for c in candidates}) != len(candidates):
            break
        if not any(_taken(c) for c in candidates):
            _reserved.update(_key(c) for c in candidates)
            return candidates
    else:
        raise RuntimeError(f"Too many naming collisions under {folder}")
    # Two members share a name (same clip name in two source folders): no common suffix can work.
    return [reserve_group(folder, [n])[0] for n in names]


def reserve(folder: Path, name: str) -> Path:
    return reserve_group(folder, [name])[0]


def release(paths: Iterable[Path]) -> None:
    for p in paths:
        _reserved.discard(_key(p))
