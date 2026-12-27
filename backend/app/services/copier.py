"""Atomic copy with streaming hash verification. See ADR 005.

Contract:
- For each file, write to {dest}.kmtmp.
- Hash the source stream while writing, then re-read the written file from disk and compare.
- If equal, os.replace to the final path. On a mismatch, retry the whole copy once, then fail.
- The source modification time is carried over: it dates every rush that has no EXIF.
- Sidecars travel together: they are passed as a group; all succeed or all are rolled back.
"""

from __future__ import annotations

import asyncio
import errno
import fcntl
import os
import shutil
from collections.abc import Callable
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
        # Called with each chunk size, so a single 60 GB clip still shows movement.
        self.on_bytes: Callable[[int], None] | None = None

    async def copy_group(self, group: list[CopyRequest]) -> list[CopyReport]:
        """All-or-nothing: if any file in the group fails, rollback the ones already renamed."""
        self._check_disk_space(group)
        completed: list[CopyReport] = []
        try:
            for req in group:
                completed.append(await self._copy_verified(req))
        except BaseException:
            # BaseException, not Exception: a cancellation (app closing mid-import) must roll back
            # too, or the group members already renamed stay on disk without any DB row.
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
                return await self._copy_verified(req)

        return await asyncio.gather(*(bound(r) for r in reqs))

    async def _copy_verified(self, req: CopyRequest) -> CopyReport:
        try:
            return await self._copy_single(req)
        except CopyVerificationError as exc:
            logger.warning("Verification mismatch, retrying once: {}", exc)
            return await self._copy_single(req)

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
                        if self.on_bytes is not None:
                            self.on_bytes(len(chunk))
                        # Throttle by bytes copied, not an exact modulus: a modulus skips every
                        # file smaller than the step and only fires on perfect boundaries.
                        if size - last_pub >= 16 * CHUNK:
                            last_pub = size
                            await bus.publish("copy.progress", {"path": str(req.source), "bytes": size})
            except OSError as exc:
                if exc.errno in (errno.ENOSPC, errno.EDQUOT):
                    raise DiskFullError(str(exc)) from exc
                raise

            # Verify the bytes that actually reached the disk, not the page cache. A flaky
            # SD-card->SSD copy can land corrupted without raising, so the reread bypasses the
            # cache (F_NOCACHE) after an fsync; otherwise it just rereads from RAM and proves nothing.
            verify_hash = await asyncio.to_thread(hash_on_disk, tmp)
            if verify_hash != src_hash.hexdigest():
                raise CopyVerificationError(f"post-write reread mismatch for {req.source}")

            await asyncio.to_thread(_carry_mtime, req.source, tmp)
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
            raise DiskFullError(
                f"espace insuffisant : {total * DISK_MARGIN / 1e9:.1f} Go nécessaires, {free / 1e9:.1f} Go libres"
            )


async def cleanup_orphan_tmps(*roots: Path, older_than: float | None = None) -> int:
    """Called at startup. A .kmtmp file means we crashed mid-copy, safe to delete.

    Sweeps every given root (the internal library plus any mounted external destination), because a
    crash mid-offload to an external drive leaves orphans the library-only sweep never reaches.
    `older_than` (epoch seconds) spares files being written by an import started during the sweep.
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
        # Off the event loop: walking a multi-TB library would otherwise freeze the startup.
        removed += await asyncio.to_thread(_remove_tmps, root, older_than)
    if removed:
        logger.info("Cleaned {} orphan .kmtmp files", removed)
    return removed


def _remove_tmps(root: Path, older_than: float | None) -> int:
    removed = 0
    for p in root.rglob("*.kmtmp"):
        try:
            # ctime, not mtime: the copier stamps the source's old mtime on the temp file.
            if older_than is not None and p.stat().st_ctime >= older_than:
                continue
            p.unlink()
            removed += 1
        except OSError:
            continue
    return removed


def _carry_mtime(source: Path, dest: Path) -> None:
    try:
        st = source.stat()
        os.utime(dest, ns=(st.st_atime_ns, st.st_mtime_ns))
    except OSError as exc:
        logger.debug("Could not carry mtime to {}: {}", dest, exc)


def hash_on_disk(
    path: Path,
    on_bytes: Callable[[int], None] | None = None,
    should_stop: Callable[[], bool] | None = None,
) -> str | None:
    """Hash the file as written on disk, bypassing the page cache (macOS F_NOCACHE) after an fsync.

    Runs in a worker thread. Reading through the cache would just rehash the bytes we just wrote from
    RAM and could never catch a silent on-disk corruption, which is the whole point of verification.
    Returns None only when should_stop() interrupts the read.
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
            if on_bytes is not None:
                on_bytes(len(chunk))
            if should_stop is not None and should_stop():
                return None
        return h.hexdigest()
    finally:
        os.close(fd)
