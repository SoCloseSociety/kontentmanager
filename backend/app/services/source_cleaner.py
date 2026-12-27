"""Safe deletion of source files after a verified offload.

The card is never touched implicitly. The UI may ask, per ingestion, whether to free the card; only
then is this called, and only for files that (1) sit on a mounted volume, (2) still hash to the expected
content and (3) have a library copy on another path that is read back in full and still matches. The
expected hash comes from the client, so without (3) a wrong payload could delete the only copy of a
clip. When a second copy was asked for, it is read back too. A mismatch (file changed, wrong file,
partial copy) leaves the source in place. This is the only place in the app that removes user files,
hence the re-verification rather than trusting a prior pass.
"""

from __future__ import annotations

import asyncio
from pathlib import Path

from sqlalchemy import select

from app.core.logger import logger
from app.db.models import FileCopy, IngestedFile
from app.db.session import get_session
from app.services.copier import hash_on_disk
from app.services.hasher import full_hash_sync_in_thread


def is_within(path: Path, roots: list[Path]) -> bool:
    """True if path resolves inside one of the allowed roots (mounted volumes)."""
    if not roots:
        return False
    try:
        resolved = path.resolve()
    except OSError:
        return False
    for root in roots:
        try:
            rr = root.resolve()
        except OSError:
            continue
        if resolved == rr or rr in resolved.parents:
            return True
    return False


async def _reads_back(path: Path, size: int, content_hash: str) -> bool:
    try:
        return path.stat().st_size == size and await asyncio.to_thread(hash_on_disk, path) == content_hash
    except OSError:
        return False


async def _has_second_copy(content_hash: str, root: Path) -> bool:
    async with get_session() as s:
        rows = (
            await s.execute(
                select(FileCopy.path, IngestedFile.size_bytes)
                .join(IngestedFile, FileCopy.file_id == IngestedFile.id)
                .where(IngestedFile.content_hash == content_hash)
            )
        ).all()
    for path, size in rows:
        if is_within(Path(path), [root]) and await _reads_back(Path(path), size, content_hash):
            return True
    return False


async def _has_live_copy(source: Path, content_hash: str) -> bool:
    async with get_session() as s:
        rows = (
            await s.execute(
                select(IngestedFile.dest_path, IngestedFile.size_bytes).where(
                    IngestedFile.content_hash == content_hash
                )
            )
        ).all()
    for dest_path, size in rows:
        dest = Path(dest_path)
        try:
            if dest.samefile(source):
                continue
        except OSError:
            continue
        if await _reads_back(dest, size, content_hash):
            return True
    return False


async def clear_sources(
    items: list[tuple[Path, str]], allowed_roots: list[Path], second_copy_root: Path | None = None
) -> dict[str, int]:
    """items: (source_path, expected_content_hash). Returns counts. Never raises on a single failure.

    See the module docstring for the three guards every deletion must pass.
    """
    deleted = 0
    skipped = 0
    failed = 0
    for source, expected in items:
        try:
            if not is_within(source, allowed_roots):
                logger.warning("Refusing to delete {}: outside any mounted volume", source)
                skipped += 1
                continue
            if not source.exists():
                skipped += 1
                continue
            actual = await full_hash_sync_in_thread(source)
            if actual != expected:
                logger.warning("Refusing to delete {}: hash mismatch (copy not verified)", source)
                skipped += 1
                continue
            if not await _has_live_copy(source, actual):
                logger.warning("Refusing to delete {}: no live copy in the library", source)
                skipped += 1
                continue
            if second_copy_root is not None and not await _has_second_copy(actual, second_copy_root):
                logger.warning("Refusing to delete {}: second copy missing or unreadable", source)
                skipped += 1
                continue
            source.unlink()
            deleted += 1
        except OSError as exc:
            logger.warning("Could not delete source {}: {}", source, exc)
            failed += 1
    logger.info("Source clear: {} deleted / {} skipped / {} failed", deleted, skipped, failed)
    return {"deleted": deleted, "skipped": skipped, "failed": failed}
