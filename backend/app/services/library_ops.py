"""Manual triage operations: move already-ingested files to a different project.

Used when detection guessed wrong or a card mixed several shoots. Files are physically relocated
under the target project's folder (keeping their date/device grouping) and their DB rows updated,
so the library stays consistent with what is on disk. Moves happen within the same library root the
file already lives on, derived from its path, so an external-drive offload is never silently pulled
back onto the internal disk.

A clip never leaves its sidecars behind: moving a video also moves the XML/SRT/THM that sits next to
it, exactly as the import kept them together.
"""

from __future__ import annotations

import asyncio
import shutil
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ProjectNotFoundError
from app.core.logger import logger
from app.db.models import Client, IngestedFile, Project
from app.db.session import get_session
from app.services import formats
from app.utils import fsnames


async def _sidecars_of(s: AsyncSession, row: IngestedFile) -> list[IngestedFile]:
    if row.file_category == "sidecar":
        return []
    path = Path(row.dest_path)
    key = formats.sidecar_group_key(path)
    candidates = (
        await s.execute(
            select(IngestedFile).where(
                IngestedFile.project_id == row.project_id,
                IngestedFile.file_category == "sidecar",
                IngestedFile.dest_path.startswith(f"{path.parent}/", autoescape=True),
            )
        )
    ).scalars().all()
    return [c for c in candidates if formats.sidecar_group_key(Path(c.dest_path)) == key]


async def _move_group(
    s: AsyncSession, rows: list[IngestedFile], project: Project, client_label: str
) -> None:
    """Move files on disk then record it. Raises after undoing the moves if any step fails."""
    sources = [Path(r.dest_path) for r in rows]
    for src in sources:
        if not src.is_file():
            # Updating the row anyway would make it point at a file that never existed there.
            raise FileNotFoundError(src)
    # Path layout is root/client/project/date/device/name (5 levels under root); keep the date and
    # device folders, swap client + project. A path too shallow raises IndexError.
    first = sources[0]
    folder = (
        first.parents[4]
        / formats.safe_component(client_label, "Sans client")
        / formats.safe_component(project.name, "Projet")
        / first.parts[-3]
        / first.parts[-2]
    )
    folder.mkdir(parents=True, exist_ok=True)
    dests = fsnames.reserve_group(folder, [src.name for src in sources])
    done: list[tuple[Path, Path]] = []
    try:
        for src, dest in zip(sources, dests, strict=True):
            await asyncio.to_thread(shutil.move, str(src), str(dest))
            done.append((src, dest))
        for row, dest in zip(rows, dests, strict=True):
            row.project_id = project.id
            row.dest_path = str(dest)
        # Commit per group: the move already happened on disk, so persisting immediately keeps the DB
        # consistent with the filesystem even if a later file in the batch crashes.
        await s.commit()
    except (OSError, SQLAlchemyError):
        for src, dest in reversed(done):
            try:
                await asyncio.to_thread(shutil.move, str(dest), str(src))
            except OSError as exc:
                logger.error("Could not move {} back to {}: {}", dest, src, exc)
        raise
    finally:
        fsnames.release(dests)


async def reassign_files(file_ids: list[str], target_project_id: str) -> dict[str, int]:
    """Counts cover every file actually moved, sidecars included."""
    moved = 0
    skipped = 0
    failed = 0
    handled: set[str] = set()
    async with get_session() as s:
        project = await s.get(Project, target_project_id)
        if project is None or project.deleted_at is not None:
            raise ProjectNotFoundError("projet de destination introuvable")
        client_label = "Sans client"
        if project.client_id is not None:
            client = await s.get(Client, project.client_id)
            client_label = client.name if client else "Client inconnu"

        for fid in file_ids:
            if fid in handled:
                continue
            row = await s.get(IngestedFile, fid)
            if row is None or row.project_id == target_project_id:
                skipped += 1
                continue
            rows = [row, *await _sidecars_of(s, row)]
            name = row.original_name
            ids = [r.id for r in rows]
            try:
                await _move_group(s, rows, project, client_label)
                moved += len(ids)
                handled.update(ids)
            except (OSError, IndexError, SQLAlchemyError) as exc:
                await s.rollback()
                # rollback() expires the loaded project; reload it for the next file.
                await s.refresh(project)
                logger.warning("Reassign failed for {}: {}", name, exc)
                failed += 1
    return {"moved": moved, "skipped": skipped, "failed": failed}
