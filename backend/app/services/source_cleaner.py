"""Safe deletion of source files after a verified offload.

The card is never touched implicitly. The UI may ask, per ingestion, whether to free the card; only
then is this called, and only for files whose full content hash still matches the copy we persisted.
A mismatch (file changed, wrong file, partial copy) leaves the source in place. This is the only
place in the app that removes user files, hence the re-verification rather than trusting a prior pass.
"""

from __future__ import annotations

from pathlib import Path

from app.core.logger import logger
from app.services.hasher import full_hash_sync_in_thread


def _within(path: Path, roots: list[Path]) -> bool:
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


async def clear_sources(items: list[tuple[Path, str]], allowed_roots: list[Path]) -> dict[str, int]:
    """items: (source_path, expected_content_hash). Returns counts. Never raises on a single failure.

    This is the only place in the app that deletes user files, so it is doubly guarded: the path must
    resolve inside a currently-mounted volume (a buggy/forged payload cannot reach files elsewhere on
    the system), AND its full content hash must still match the copy we verified during import.
    """
    deleted = 0
    skipped = 0
    failed = 0
    for source, expected in items:
        try:
            if not _within(source, allowed_roots):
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
            source.unlink()
            deleted += 1
        except OSError as exc:
            logger.warning("Could not delete source {}: {}", source, exc)
            failed += 1
    logger.info("Source clear: {} deleted / {} skipped / {} failed", deleted, skipped, failed)
    return {"deleted": deleted, "skipped": skipped, "failed": failed}
