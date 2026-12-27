"""Integrity check: re-read library files and second copies, compare with the hash taken at import.

Disks fail silently. A clip that was perfect the day of the shoot can be unreadable a year later, and
nobody notices before the edit. The check is read-only on media. Repairing is a separate, explicit action:
it brings a file back from its second copy and keeps the damaged one beside it, renamed.
"""

from __future__ import annotations

import asyncio
import os
import time
from dataclasses import asdict, dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any

from sqlalchemy import select

from app.core.errors import ConflictError, CopyVerificationError
from app.core.logger import logger
from app.db.models import FileCopy, IngestedFile, IntegrityCheck
from app.db.session import get_session
from app.services.copier import Copier, CopyRequest, hash_on_disk
from app.services.events import bus
from app.services.notifier import announce
from app.utils.background import TaskSet
from app.utils.clock import utcnow
from app.utils.ids import new_id

_MAX_PROBLEMS = 200


@dataclass(slots=True)
class CheckRun:
    id: str
    project_id: str | None
    status: str = "running"  # running | done | cancelled | failed
    done: int = 0
    total: int = 0
    bytes_done: int = 0
    bytes_total: int = 0
    filename: str = ""
    ok: int = 0
    corrupted: int = 0
    missing: int = 0
    unreadable: int = 0
    offline: int = 0
    # The first ones only: a dead disk would otherwise send thousands of rows at every poll.
    problems: list[dict[str, Any]] = field(default_factory=list)
    repair_status: str | None = None  # running | done
    repaired: int = 0
    unrepaired: int = 0
    stop: bool = False

    def to_dict(self) -> dict[str, Any]:
        out = asdict(self)
        del out["stop"]
        return out


_current: CheckRun | None = None
_tasks = TaskSet()


def current() -> dict[str, Any] | None:
    return _current.to_dict() if _current else None


def cancel() -> bool:
    if _current is None or _current.status != "running":
        return False
    _current.stop = True
    return True


async def shutdown() -> None:
    cancel()
    await _tasks.shutdown()


def start(project_id: str | None) -> CheckRun:
    """One check at a time: two would only make the same disk seek back and forth."""
    global _current
    if _current is not None and "running" in (_current.status, _current.repair_status):
        raise ConflictError("un contrôle ou une réparation est déjà en cours")
    _current = CheckRun(id=new_id("chk_"), project_id=project_id)
    _tasks.spawn(_drive(_current))
    return _current


def start_repair() -> CheckRun:
    """Bring back the library files the last check found damaged, from their second copies."""
    run = _current
    if run is None or "running" in (run.status, run.repair_status):
        raise ConflictError("aucun contrôle terminé à réparer")
    if not any(p["where"] == "library" for p in run.problems):
        raise ConflictError("aucun fichier de la bibliothèque à réparer")
    run.repair_status, run.repaired, run.unrepaired = "running", 0, 0
    _tasks.spawn(_repair(run))
    return run


async def _repair(run: CheckRun) -> None:
    try:
        for problem in [p for p in run.problems if p["where"] == "library"]:
            if await _restore(str(problem["file_id"])):
                run.repaired += 1
                run.problems.remove(problem)
            else:
                run.unrepaired += 1
    finally:
        # The last check on record must stop counting what has just been fixed.
        async with get_session() as s:
            row = await s.get(IntegrityCheck, run.id)
            if row is not None:
                row.problems = max(0, row.problems - run.repaired)
                await s.commit()
        run.repair_status = "done"


async def _restore(file_id: str) -> bool:
    async with get_session() as s:
        f = await s.get(IngestedFile, file_id)
        paths = (await s.execute(select(FileCopy.path).where(FileCopy.file_id == file_id))).scalars().all()
    if f is None:
        return False
    dest = Path(f.dest_path)
    aside = dest.with_name(dest.name + ".abime")
    for source in map(Path, paths):
        try:
            # Read in full before touching anything: a copy that rotted too must not replace the original.
            if await asyncio.to_thread(hash_on_disk, source) != f.content_hash:
                continue
            if dest.exists():
                if aside.exists():
                    logger.warning("Repair skipped, a damaged version is already kept: {}", aside)
                    return False
                os.rename(dest, aside)
            try:
                [report] = await Copier(workers=1).copy_group([CopyRequest(source=source, dest=dest)])
                if report.content_hash != f.content_hash:
                    dest.unlink(missing_ok=True)
                    raise CopyVerificationError(f"la deuxième copie a changé : {source.name}")
            except BaseException:
                if aside.exists() and not dest.exists():
                    os.rename(aside, dest)
                raise
            logger.info("Restored {} from {}", dest, source)
            return True
        except Exception as exc:
            logger.warning("Could not restore {} from {}: {}", dest, source, exc)
    return False


async def _drive(run: CheckRun) -> None:
    started = utcnow()
    clock = time.monotonic()
    status = "cancelled"
    try:
        await _check(run)
        if not run.stop:
            # On record before it shows as done: whoever sees "done" may read or correct that record.
            await _record(run, started)
            status = "done"
    except Exception as exc:
        logger.exception("Integrity check failed: {}", exc)
        status = "failed"
    finally:
        run.status = status
    await bus.publish("integrity.completed", {k: v for k, v in run.to_dict().items() if k != "problems"})
    problems = run.corrupted + run.missing + run.unreadable
    await announce(
        f"Contrôle terminé : {problems} fichier(s) à regarder." if problems else "Contrôle terminé : aucun problème.",
        time.monotonic() - clock,
    )


async def _record(run: CheckRun, started: datetime) -> None:
    async with get_session() as s:
        s.add(
            IntegrityCheck(
                id=run.id,
                project_id=run.project_id,
                started_at=started,
                ended_at=utcnow(),
                ok=run.ok,
                problems=run.corrupted + run.missing + run.unreadable,
                offline=run.offline,
            )
        )
        await s.commit()


async def _check(run: CheckRun) -> None:
    files = select(IngestedFile)
    copies = select(FileCopy, IngestedFile).join(IngestedFile, FileCopy.file_id == IngestedFile.id)
    if run.project_id:
        files = files.where(IngestedFile.project_id == run.project_id)
        copies = copies.where(IngestedFile.project_id == run.project_id)
    async with get_session() as s:
        targets: list[tuple[str, IngestedFile, FileCopy | None]] = [
            (f.dest_path, f, None) for f in (await s.execute(files)).scalars()
        ]
        targets += [(c.path, f, c) for c, f in (await s.execute(copies)).all()]
    # Disk by disk, in path order: the friendliest pattern for a spinning drive.
    targets.sort(key=lambda t: t[0])
    run.total = len(targets)
    run.bytes_total = sum(f.size_bytes for _, f, _ in targets)

    def on_bytes(n: int) -> None:
        run.bytes_done += n

    for path_str, f, copy in targets:
        if run.stop:
            return
        run.filename = f.original_name
        end = run.bytes_done + f.size_bytes
        state = await asyncio.to_thread(_state_of, Path(path_str), f, run, on_bytes)
        if state is None:
            return
        setattr(run, state, getattr(run, state) + 1)
        if state not in ("ok", "offline") and len(run.problems) < _MAX_PROBLEMS:
            run.problems.append(
                {
                    "file_id": f.id,
                    "name": f.original_name,
                    "path": path_str,
                    "state": state,
                    "where": "copy" if copy else "library",
                }
            )
        if copy is not None and state != "offline":
            await _mark(copy.id, healthy=state == "ok")
        run.done += 1
        run.bytes_done = end


def _state_of(path: Path, f: IngestedFile, run: CheckRun, on_bytes: Any) -> str | None:
    """ok | corrupted | missing | unreadable | offline, or None when interrupted."""
    try:
        size = path.stat().st_size
    except FileNotFoundError:
        return "offline" if is_offline(path) else "missing"
    except OSError:
        return "unreadable"
    if size != f.size_bytes:
        return "corrupted"
    try:
        digest = hash_on_disk(path, on_bytes=on_bytes, should_stop=lambda: run.stop)
    except OSError:
        # The disk may have been pulled mid-read: that says nothing about the file.
        return "offline" if is_offline(path) else "unreadable"
    if digest is None:
        return None
    return "ok" if digest == f.content_hash else "corrupted"


def is_offline(path: Path) -> bool:
    parts = path.parts
    return len(parts) > 2 and parts[1] == "Volumes" and not Path("/Volumes", parts[2]).exists()


async def _mark(copy_id: str, *, healthy: bool) -> None:
    async with get_session() as s:
        row = await s.get(FileCopy, copy_id)
        if row is not None:
            row.healthy = int(healthy)
            if healthy:
                row.verified_at = utcnow()
            await s.commit()


async def last_check(project_id: str | None) -> dict[str, Any] | None:
    async with get_session() as s:
        row = (
            await s.execute(
                select(IntegrityCheck)
                .where(IntegrityCheck.project_id.is_(None) if project_id is None else IntegrityCheck.project_id == project_id)
                .order_by(IntegrityCheck.ended_at.desc())
                .limit(1)
            )
        ).scalar_one_or_none()
    if row is None:
        return None
    return {"ended_at": row.ended_at.isoformat(), "ok": row.ok, "problems": row.problems, "offline": row.offline}
