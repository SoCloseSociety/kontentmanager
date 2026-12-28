"""Which files of a card the library already holds, judged on content.

A name and a size prove nothing: cameras reuse names after a counter reset, and uncompressed RAW or
fixed-length WAV files all weigh the same. Someone may wipe the card on the strength of this answer.
"""

from __future__ import annotations

import asyncio
from collections import defaultdict
from pathlib import Path
from typing import Any

from sqlalchemy import select

from app.db.models import IngestedFile
from app.db.session import get_session
from app.services.hasher import partial_hash
from app.services.ingest import still_in_library
from app.services.scanner import ScannedFile, Scanner

_MEDIA = ("photo", "raw", "video", "audio")
_CACHE_MAX = 50_000
_hashes: dict[tuple[str, int, float], str] = {}


async def find(mount: Path, volume_uuid: str) -> dict[str, Any]:
    scan = await Scanner().scan(mount, volume_uuid, include_other=True)
    async with get_session() as s:
        rows = (await s.execute(select(IngestedFile.partial_hash, IngestedFile.size_bytes, IngestedFile.dest_path))).all()
    held = await asyncio.to_thread(_held, [(h, n, p) for h, n, p in rows])
    known: list[ScannedFile] = []
    for f in scan.files:
        wanted = held.get(f.size_bytes)
        # Only files sharing a size with the library are read: a new card costs nothing.
        if wanted and await _hash(f) in wanted:
            known.append(f)
    media = [f for f in scan.files if f.category in _MEDIA]
    return {
        "paths": [f.relative_path for f in known],
        "bytes": sum(f.size_bytes for f in known),
        "media": sum(1 for f in known if f.category in _MEDIA),
        "media_total": len(media),
    }


def _held(rows: list[tuple[str, int, str]]) -> dict[int, set[str]]:
    held: dict[int, set[str]] = defaultdict(set)
    for digest, size, dest in rows:
        if still_in_library(dest):
            held[size].add(digest)
    return held


async def _hash(f: ScannedFile) -> str | None:
    key = (str(f.path), f.size_bytes, f.mtime.timestamp())
    if key not in _hashes:
        try:
            digest, _ = await partial_hash(f.path)
        except OSError:
            return None
        if len(_hashes) >= _CACHE_MAX:
            _hashes.clear()
        _hashes[key] = digest
    return _hashes[key]
