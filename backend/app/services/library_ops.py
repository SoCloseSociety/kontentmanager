"""Manual triage operations: move already-ingested files to a different project.

Used when detection guessed wrong or a card mixed several shoots. Files are physically relocated
under the target project's folder (keeping their date/device grouping) and their DB rows updated,
so the library stays consistent with what is on disk. Moves happen within the same library root the
file already lives on, derived from its path, so an external-drive offload is never silently pulled
back onto the internal disk.
"""

from __future__ import annotations

import shutil
from pathlib import Path

from app.core.logger import logger
from app.db.models import Client, IngestedFile, Project
from app.db.session import get_session
from app.services import formats


def _unique_in(folder: Path, name: str) -> Path:
    candidate = folder / name
    if not candidate.exists():
        return candidate
    stem, suffix = candidate.stem, candidate.suffix
    for i in range(1, 1000):
        alt = folder / f"{stem}_{i:03d}{suffix}"
        if not alt.exists():
            return alt
    raise RuntimeError(f"Too many naming collisions under {folder}")


async def reassign_files(file_ids: list[str], target_project_id: str) -> dict[str, int]:
    moved = 0
    skipped = 0
    failed = 0
    async with get_session() as s:
        project = await s.get(Project, target_project_id)
        if project is None:
            raise ValueError("target project not found")
        client_label = "Sans client"
        if project.client_id is not None:
            client = await s.get(Client, project.client_id)
            client_label = client.name if client else "Client inconnu"

        for fid in file_ids:
            row = await s.get(IngestedFile, fid)
            if row is None:
                skipped += 1
                continue
            if row.project_id == target_project_id:
                skipped += 1
                continue
            src = Path(row.dest_path)
            try:
                # Path layout is root/client/project/date/device/name (5 levels under root); keep the
                # date and device folders, swap client + project. Every imported file follows this
                # shape (built by ingest._dest_folder); a path too shallow raises IndexError below and
                # is counted as failed rather than misfiled.
                root = src.parents[4]
                date_folder = src.parts[-3]
                device_folder = src.parts[-2]
                folder = (
                    root
                    / formats.safe_component(client_label, "Sans client")
                    / formats.safe_component(project.name, "Projet")
                    / date_folder
                    / device_folder
                )
                folder.mkdir(parents=True, exist_ok=True)
                dest = _unique_in(folder, src.name)
                if src.exists():
                    shutil.move(str(src), str(dest))
                row.project_id = target_project_id
                row.dest_path = str(dest)
                # Commit per file: the move already happened on disk, so persisting immediately keeps
                # the DB consistent with the filesystem even if a later file in the batch crashes.
                await s.commit()
                moved += 1
            except (OSError, IndexError) as exc:
                await s.rollback()
                logger.warning("Reassign skipped for {}: {}", src, exc)
                failed += 1
    return {"moved": moved, "skipped": skipped, "failed": failed}
