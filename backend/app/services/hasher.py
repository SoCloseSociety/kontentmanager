"""xxhash helpers. Partial hash = xxh3(first 1 MB) + size. Full hash = streaming xxh3.

See ADR 004 for the two-tier rationale.
"""

from __future__ import annotations

import asyncio
from pathlib import Path

import aiofiles
import xxhash

PARTIAL_BYTES = 1024 * 1024
CHUNK = 1024 * 1024 * 4


async def partial_hash(path: Path) -> tuple[str, int]:
    """Return (partial_hash, size_bytes). Partial = xxh3(first 1 MB) plus size encoded in the string."""
    size = path.stat().st_size
    h = xxhash.xxh3_128()
    async with aiofiles.open(path, "rb") as f:
        data = await f.read(PARTIAL_BYTES)
    h.update(data)
    return f"{h.hexdigest()}:{size}", size


async def full_hash(path: Path) -> str:
    h = xxhash.xxh3_128()
    async with aiofiles.open(path, "rb") as f:
        while True:
            chunk = await f.read(CHUNK)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest()


async def full_hash_sync_in_thread(path: Path) -> str:
    return await asyncio.to_thread(_full_hash_sync, path)


def _full_hash_sync(path: Path) -> str:
    h = xxhash.xxh3_128()
    with open(path, "rb") as f:
        while True:
            chunk = f.read(CHUNK)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest()
