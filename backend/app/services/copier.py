"""Atomic copy with streaming hash verification. See ADR 005.

Contract:
- For each file, write to {dest}.kmtmp.
- Stream hashes of source and destination concurrently (one hash object per stream).
- On completion: compare hashes. If equal, os.replace to final path. Otherwise retry once then fail.
- Sidecars travel together: they are passed as a group; all succeed or all are rolled back.
"""

from __future__ import annotations

import asyncio
import fcntl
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

        # One hash over the source stream. The integrity check that matters is the post-write
        # reread from disk (below): hashing the in-memory write buffer twice would be tautological.
        src_hash = xxhash.xxh3_128()
        size = 0
        last_pub = 0
        replaced = False
        try:
            try:
                async with aiofiles.open(req.source, "rb") as fin, aiofiles.open(tmp, "wb") as fout:
                    while True:
                        chunk = await fin.read(CHUNK)
                        if not chunk:
                            break
                        await fout.write(chunk)
                        src_hash.update(chunk)
                        size += len(chunk)
                        # Throttle by bytes copied, not an exact modulus: a modulus skips every
                        # file smaller than the step and only fires on perfect boundaries.
                        if size - last_pub >= 16 * CHUNK:
                            last_pub = size
                            await bus.publish("copy.progress", {"path": str(req.source), "bytes": size})
            except OSError as exc:
                if "No space left" in str(exc):
                    raise DiskFullError(str(exc)) from exc
                raise

            # Verify the bytes that actually reached the disk, not the page cache. A flaky
            # SD-card->SSD copy can land corrupted without raising, so the reread bypasses the
            # cache (F_NOCACHE) after an fsync; otherwise it just rereads from RAM and proves nothing.
            verify_hash = await asyncio.to_thread(_verify_on_disk, tmp)
            if verify_hash != src_hash.hexdigest():
                raise CopyVerificationError(f"post-write reread mismatch for {req.source}")

            os.replace(tmp, req.dest)
            replaced = True
        finally:
            # Any exit before os.replace (error, cancellation, disk-full) must not leave a .kmtmp
            # orphan behind, especially on external drives the startup sweep does not reach.
            if not replaced:
                try:
                    tmp.unlink(missing_ok=True)
                except OSError:
                    pass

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


async def cleanup_orphan_tmps(*roots: Path) -> int:
    """Called at startup. A .kmtmp file means we crashed mid-copy, safe to delete.

    Sweeps every given root (the internal library plus any mounted external destination), because a
    crash mid-offload to an external drive leaves orphans the library-only sweep never reaches.
    """
    removed = 0
    seen: set[Path] = set()
    for root in roots:
        try:
            resolved = root.resolve()
        except OSError:
            resolved = root
        if resolved in seen or not root.exists():
            continue
        seen.add(resolved)
        for p in root.rglob("*.kmtmp"):
            try:
                p.unlink()
                removed += 1
            except OSError:
                continue
    if removed:
        logger.info("Cleaned {} orphan .kmtmp files", removed)
    return removed


def _verify_on_disk(path: Path) -> str:
    """Hash the file as written on disk, bypassing the page cache (macOS F_NOCACHE) after an fsync.

    Runs in a worker thread. Reading through the cache would just rehash the bytes we just wrote from
    RAM and could never catch a silent on-disk corruption, which is the whole point of verification.
    """
    fd = os.open(path, os.O_RDONLY)
    try:
        nocache = getattr(fcntl, "F_NOCACHE", None)
        if nocache is not None:
            try:
                fcntl.fcntl(fd, nocache, 1)
            except OSError:
                pass
        try:
            os.fsync(fd)
        except OSError:
            pass
        h = xxhash.xxh3_128()
        while True:
            chunk = os.read(fd, CHUNK)
            if not chunk:
                break
            h.update(chunk)
        return h.hexdigest()
    finally:
        os.close(fd)
