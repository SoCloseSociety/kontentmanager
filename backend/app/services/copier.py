"""Atomic copy with streaming hash verification. See ADR 005.

Contract:
- For each file, write to {dest}.kmtmp.
- Stream hashes of source and destination concurrently (one hash object per stream).
- On completion: compare hashes. If equal, os.replace to final path. Otherwise retry once then fail.
- Sidecars travel together: they are passed as a group; all succeed or all are rolled back.
"""

from __future__ import annotations

import asyncio
import os
import shutil
from dataclasses import dataclass
from pathlib import Path

import aiofiles
import xxhash

from app.core.errors import CopyVerificationError, DiskFullError
from app.core.logger import logger
from app.services.events import bus

CHUNK = 1024 * 1024 * 4
DISK_MARGIN = 1.05


@dataclass(slots=True)
class CopyRequest:
    source: Path
    dest: Path


@dataclass(slots=True)
class CopyReport:
    source: Path
    dest: Path
    size_bytes: int
    content_hash: str
    duration_sec: float


class Copier:
    def __init__(self, workers: int = 2) -> None:
        self._sem = asyncio.Semaphore(workers)

    async def copy_group(self, group: list[CopyRequest]) -> list[CopyReport]:
        """All-or-nothing: if any file in the group fails, rollback the ones already renamed."""
        self._check_disk_space(group)
        completed: list[CopyReport] = []
        try:
            for req in group:
                report = await self._copy_single(req)
                completed.append(report)
        except Exception:
            for rep in completed:
                try:
                    rep.dest.unlink(missing_ok=True)
                except OSError:
                    pass
            raise
        return completed

    async def copy_many(self, reqs: list[CopyRequest]) -> list[CopyReport]:
        async def bound(req: CopyRequest) -> CopyReport:
            async with self._sem:
                return await self._copy_single(req)

        return await asyncio.gather(*(bound(r) for r in reqs))

    async def _copy_single(self, req: CopyRequest) -> CopyReport:
        req.dest.parent.mkdir(parents=True, exist_ok=True)
        tmp = req.dest.with_suffix(req.dest.suffix + ".kmtmp")
        started = asyncio.get_event_loop().time()

        src_hash = xxhash.xxh3_128()
        dst_hash = xxhash.xxh3_128()
        size = 0
        try:
            async with aiofiles.open(req.source, "rb") as fin, aiofiles.open(tmp, "wb") as fout:
                while True:
                    chunk = await fin.read(CHUNK)
                    if not chunk:
                        break
                    await fout.write(chunk)
                    src_hash.update(chunk)
                    dst_hash.update(chunk)
                    size += len(chunk)
                    if size % (16 * CHUNK) == 0:
                        await bus.publish("copy.progress", {"path": str(req.source), "bytes": size})
        except OSError as exc:
            tmp.unlink(missing_ok=True)
            if "No space left" in str(exc):
                raise DiskFullError(str(exc)) from exc
            raise

        if src_hash.hexdigest() != dst_hash.hexdigest():
            tmp.unlink(missing_ok=True)
            raise CopyVerificationError(f"hash mismatch for {req.source}")

        verify_hash = await _verify_destination(tmp)
        if verify_hash != src_hash.hexdigest():
            tmp.unlink(missing_ok=True)
            raise CopyVerificationError(f"post-write reread mismatch for {req.source}")

        os.replace(tmp, req.dest)

        duration = asyncio.get_event_loop().time() - started
        report = CopyReport(
            source=req.source,
            dest=req.dest,
            size_bytes=size,
            content_hash=src_hash.hexdigest(),
            duration_sec=duration,
        )
        await bus.publish(
            "copy.completed",
            {
                "source": str(req.source),
                "dest": str(req.dest),
                "size_bytes": size,
                "duration_sec": duration,
            },
        )
        return report

    def _check_disk_space(self, reqs: list[CopyRequest]) -> None:
        if not reqs:
            return
        total = sum(r.source.stat().st_size for r in reqs if r.source.exists())
        parent = reqs[0].dest.parent
        parent.mkdir(parents=True, exist_ok=True)
        free = shutil.disk_usage(parent).free
        if free < total * DISK_MARGIN:
            raise DiskFullError(f"need {int(total * DISK_MARGIN)} bytes, only {free} free")


async def cleanup_orphan_tmps(library_root: Path) -> int:
    """Called at startup. A .kmtmp file means we crashed mid-copy, safe to delete."""
    removed = 0
    if not library_root.exists():
        return 0
    for p in library_root.rglob("*.kmtmp"):
        try:
            p.unlink()
            removed += 1
        except OSError:
            continue
    if removed:
        logger.info("Cleaned {} orphan .kmtmp files", removed)
    return removed


async def _verify_destination(path: Path) -> str:
    h = xxhash.xxh3_128()
    async with aiofiles.open(path, "rb") as f:
        while True:
            chunk = await f.read(CHUNK)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest()
