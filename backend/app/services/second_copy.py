"""Second verified copy of a project on another disk.

The copy is made from the library file, not from the card: the import core stays untouched, a problem
on the second disk can never harm the first copy, and the card is free as soon as the import ends.
The result is compared with the hash recorded at import, so a library file that rotted since then is
refused instead of being propagated.

A run copies whatever the project still lacks on that disk, which makes it resumable: launching it
again after an unplugged drive only does the rest.
"""

from __future__ import annotations

import asyncio
import os
import shutil
import time
from collections import defaultdict
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

from sqlalchemy import delete, distinct, func, select

from app.core.errors import (
    ConflictError,
    CopyVerificationError,
    DestinationUnavailableError,
    DiskFullError,
    KMError,
    ProjectNotFoundError,
)
from app.core.logger import logger
from app.db.models import FileCopy, IngestedFile, Project
from app.db.session import get_session
from app.services import formats
from app.services.copier import DISK_MARGIN, Copier, CopyRequest, hash_on_disk
from app.services.events import bus
from app.services.notifier import announce
from app.services.source_cleaner import is_within
from app.utils import fsnames
from app.utils.background import TaskSet
from app.utils.clock import utcnow
from app.utils.ids import new_id

_KEEP_FINISHED = 20


@dataclass(slots=True)
class BackupRun:
    id: str
    project_id: str
    root: str
    status: str = "running"  # running | done | cancelled | failed
    done: int = 0
    total: int = 0
    bytes_done: int = 0
    bytes_total: int = 0
    copied: int = 0
    failed: int = 0
    error: str | None = None
    stop: bool = False

    def to_dict(self) -> dict[str, Any]:
        out = asdict(self)
        del out["stop"]
        return out


_runs: dict[str, BackupRun] = {}
_tasks = TaskSet()
# Two cards of the same project often finish together: their copies queue up rather than both writing
# the same missing files.
_locks: dict[str, asyncio.Lock] = {}


def list_runs() -> list[dict[str, Any]]:
    return [r.to_dict() for r in reversed(_runs.values())]


def latest(project_id: str, root: Path) -> BackupRun | None:
    """The last attempt counts: a retry that succeeds makes up for an earlier failure."""
    return next((r for r in reversed(_runs.values()) if r.project_id == project_id and r.root == str(root)), None)


def cancel(run_id: str) -> bool:
    run = _runs.get(run_id)
    if run is None or run.status != "running":
        return False
    run.stop = True
    return True


async def shutdown() -> None:
    for run in _runs.values():
        run.stop = True
    await _tasks.shutdown()


def same_disk(a: Path, b: Path) -> bool:
    """A copy next to the original does not survive the disk. Unreadable paths count as distinct:
    the copy itself will then fail with the real reason."""
    try:
        return os.stat(_existing(a)).st_dev == os.stat(_existing(b)).st_dev
    except OSError:
        return False


def _existing(path: Path) -> Path:
    while not path.exists() and path != path.parent:
        path = path.parent
    return path


async def start(project_id: str, root: Path, *, queue: bool = False) -> BackupRun:
    """With queue=True, wait behind a copy of the same project instead of refusing."""
    async with get_session() as s:
        project = await s.get(Project, project_id)
        if project is None or project.deleted_at is not None:
            raise ProjectNotFoundError("projet introuvable")
    if not queue and any(r.status == "running" and r.project_id == project_id for r in _runs.values()):
        raise ConflictError("une sauvegarde de ce projet est déjà en cours")
    run = BackupRun(id=new_id("bak_"), project_id=project_id, root=str(root))
    _runs[run.id] = run
    finished = [r.id for r in _runs.values() if r.status != "running"]
    for old in finished[: max(0, len(finished) - _KEEP_FINISHED)]:
        del _runs[old]
    _tasks.spawn(_drive(run))
    return run


async def _drive(run: BackupRun) -> None:
    started = time.monotonic()
    try:
        async with _locks.setdefault(run.project_id, asyncio.Lock()):
            await _copy_missing(run)
        run.status = "cancelled" if run.stop else "done"
    except KMError as exc:
        run.status, run.error = "failed", exc.message
    except Exception as exc:
        logger.exception("Second copy {} failed: {}", run.id, exc)
        run.status, run.error = "failed", str(exc)[:300] or "sauvegarde échouée"
    finally:
        if run.status == "running":
            run.status = "cancelled"
    await bus.publish("backup.completed", run.to_dict())
    good = run.status == "done" and not run.failed
    await announce(
        "Deuxième copie terminée et vérifiée." if good else "Deuxième copie incomplète. Ouvre l'app pour la relancer.",
        time.monotonic() - started,
    )


async def _missing(project_id: str, root: Path) -> list[IngestedFile]:
    """Files of the project without a sound copy under root."""
    async with get_session() as s:
        files = (
            await s.execute(
                select(IngestedFile).where(IngestedFile.project_id == project_id).order_by(IngestedFile.dest_path)
            )
        ).scalars().all()
        copies = (
            await s.execute(
                select(FileCopy)
                .join(IngestedFile, FileCopy.file_id == IngestedFile.id)
                .where(IngestedFile.project_id == project_id, FileCopy.healthy == 1)
            )
        ).scalars().all()
    held = {c.file_id for c in copies if is_within(Path(c.path), [root]) and Path(c.path).is_file()}
    # A project may be spread over several disks. What already lives on this one is left out:
    # duplicating it there protects nothing.
    folders = {Path(f.dest_path).parent for f in files}
    local = {d for d in folders if same_disk(d, root)}
    return [f for f in files if f.id not in held and Path(f.dest_path).parent not in local]


async def _copy_missing(run: BackupRun) -> None:
    root = Path(run.root)
    files = await _missing(run.project_id, root)
    run.total = len(files)
    run.bytes_total = sum(f.size_bytes for f in files)
    if not files:
        return
    try:
        root.mkdir(parents=True, exist_ok=True)
        free = shutil.disk_usage(root).free
    except OSError as exc:
        raise DestinationUnavailableError(f"disque de sauvegarde inaccessible : {root}") from exc
    if free < run.bytes_total * DISK_MARGIN:
        raise DiskFullError(
            f"espace insuffisant sur le disque de sauvegarde : {run.bytes_total * DISK_MARGIN / 1e9:.1f} Go "
            f"nécessaires, {free / 1e9:.1f} Go libres"
        )

    groups: dict[str, list[IngestedFile]] = defaultdict(list)
    for f in files:
        groups[formats.sidecar_group_key(Path(f.dest_path))].append(f)

    copier = Copier(workers=1)

    def on_bytes(n: int) -> None:
        run.bytes_done += n

    copier.on_bytes = on_bytes
    for group in groups.values():
        if run.stop:
            return
        group_end = run.bytes_done + sum(f.size_bytes for f in group)
        try:
            await _copy_group(copier, group, root)
            run.copied += len(group)
        except Exception as exc:
            logger.warning("Second copy failed for {}: {}", group[0].original_name, exc)
            if isinstance(exc, DiskFullError):
                raise DiskFullError("le disque de sauvegarde est plein") from exc
            if not root.exists():
                raise DestinationUnavailableError("le disque de sauvegarde a été débranché") from exc
            run.failed += len(group)
        run.done += len(group)
        run.bytes_done = group_end


async def _copy_group(copier: Copier, group: list[IngestedFile], root: Path) -> None:
    # Same readable tree as the library: client/project/date/device.
    folder = root.joinpath(*Path(group[0].dest_path).parts[-5:-1])
    names = [Path(f.dest_path).name for f in group]
    if await _already_there(folder, names, group):
        await _record(group, [folder / n for n in names])
        return
    dests = fsnames.reserve_group(folder, names)
    try:
        reports = await copier.copy_group(
            [CopyRequest(source=Path(f.dest_path), dest=d) for f, d in zip(group, dests, strict=True)]
        )
        try:
            for f, report in zip(group, reports, strict=True):
                if report.content_hash != f.content_hash:
                    raise CopyVerificationError(f"le fichier de la librairie a changé : {f.original_name}")
            await _record(group, dests)
        except Exception:
            for d in dests:
                d.unlink(missing_ok=True)
            raise
    finally:
        fsnames.release(dests)


async def _already_there(folder: Path, names: list[str], group: list[IngestedFile]) -> bool:
    """Recognise a copy made before this database existed instead of writing C0001_001.MP4 beside it."""
    for name, f in zip(names, group, strict=True):
        path = folder / name
        try:
            if path.stat().st_size != f.size_bytes:
                return False
        except OSError:
            return False
        if await asyncio.to_thread(hash_on_disk, path) != f.content_hash:
            return False
    return True


async def _record(group: list[IngestedFile], dests: list[Path]) -> None:
    async with get_session() as s:
        # This copy replaces the damaged or vanished ones: keeping them would report a solved problem forever.
        stale = delete(FileCopy).where(
            FileCopy.file_id.in_([f.id for f in group]),
            FileCopy.healthy == 0,
            FileCopy.path.not_in([str(d) for d in dests]),
        )
        await s.execute(stale)
        for f, dest in zip(group, dests, strict=True):
            row = (await s.execute(select(FileCopy).where(FileCopy.path == str(dest)))).scalar_one_or_none()
            if row is None:
                s.add(FileCopy(id=new_id("cop_"), file_id=f.id, path=str(dest)))
            else:
                row.file_id, row.healthy, row.verified_at = f.id, 1, utcnow()
        await s.commit()


async def protection(project_id: str | None) -> dict[str, int]:
    """How many files (of a project, or all) have a second copy, as far as the last check knows."""
    total = select(func.count(IngestedFile.id))
    held = select(func.count(distinct(FileCopy.file_id))).join(IngestedFile).where(FileCopy.healthy == 1)
    if project_id:
        total = total.where(IngestedFile.project_id == project_id)
        held = held.where(IngestedFile.project_id == project_id)
    async with get_session() as s:
        return {
            "total": (await s.execute(total)).scalar_one(),
            "protected": (await s.execute(held)).scalar_one(),
        }
