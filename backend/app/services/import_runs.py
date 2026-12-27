"""Background import runs, observable by id.

Offloading a card takes minutes to hours. Holding one HTTP request open that long breaks in WebKit
(idle requests are dropped while the import silently carries on) and loses the result as soon as the
user navigates away. A run therefore lives in its own task and the UI polls its state.
"""

from __future__ import annotations

import asyncio
import time
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any

from app.core.errors import ConflictError, ImportInProgressError, KMError, NotFoundError
from app.core.logger import logger
from app.services import ingest, second_copy
from app.services.ingest import IngestOrchestrator, Progress
from app.services.notifier import announce
from app.services.scanner import ScanResult
from app.services.source_cleaner import clear_sources
from app.utils.background import TaskSet
from app.utils.ids import new_id

_KEEP_FINISHED = 20


@dataclass(slots=True)
class ImportRun:
    id: str
    volume_uuid: str
    project_id: str
    status: str = "running"  # running | done | failed
    progress: Progress = field(default_factory=Progress)
    result: dict[str, Any] | None = None
    error: dict[str, str] | None = None
    # Freeing the card re-hashes every source, which takes as long as reading it: background too.
    clear_status: str | None = None  # running | done
    clear_result: dict[str, int] | None = None
    # Asked for at launch: once the import ends, the project is also copied to this other disk.
    backup_root: Path | None = None
    backup_launched: bool = False
    backup_error: str | None = None

    def to_dict(self) -> dict[str, Any]:
        result = None
        if self.result is not None:
            # The per-file list runs to thousands of entries and the UI polls: send its size only.
            result = {k: v for k, v in self.result.items() if k != "verified_sources"}
            result["verified_count"] = len(self.result["verified_sources"])
        return {
            "id": self.id,
            "volume_uuid": self.volume_uuid,
            "project_id": self.project_id,
            "status": self.status,
            "progress": asdict(self.progress),
            "result": result,
            "error": self.error,
            "clear_status": self.clear_status,
            "clear_result": self.clear_result,
            "backup": self._backup(),
        }

    def _backup(self) -> dict[str, Any] | None:
        if self.backup_root is None:
            return None
        run = second_copy.latest(self.project_id, self.backup_root) if self.backup_launched else None
        if run is not None:
            return run.to_dict()
        # Not launched: still waiting for the import, or refused.
        status = "failed" if self.backup_error or self.status == "failed" else "waiting"
        return {"root": str(self.backup_root), "status": status, "error": self.backup_error}


_runs: dict[str, ImportRun] = {}
_tasks = TaskSet()


def start(
    scan: ScanResult, project_id: str, destination_root: Path | None, backup_root: Path | None = None
) -> ImportRun:
    if any(r.status == "running" and r.volume_uuid == scan.volume_uuid for r in _runs.values()):
        raise ImportInProgressError("un import est déjà en cours pour ce support")
    run = ImportRun(
        id=new_id("run_"), volume_uuid=scan.volume_uuid, project_id=project_id, backup_root=backup_root
    )
    _runs[run.id] = run
    _tasks.spawn(_drive(run, scan, destination_root))
    _forget_old()
    return run


def start_clear(run_id: str, allowed_roots: list[Path]) -> ImportRun:
    """Free the card from the files this run copied and verified. Explicit user action only."""
    run = _runs.get(run_id)
    if run is None or run.result is None:
        raise NotFoundError("import introuvable")
    if run.clear_status is not None:
        raise ConflictError("la libération de ce support a déjà été demandée")
    if ingest.is_volume_busy(run.volume_uuid):
        raise ImportInProgressError("un import est en cours pour ce support")
    if run.backup_root is not None:
        backup = second_copy.latest(run.project_id, run.backup_root) if run.backup_launched else None
        if backup is None or backup.status != "done" or backup.failed:
            raise ConflictError("la deuxième copie n'est pas terminée : le support reste intact")
    run.clear_status = "running"
    items = [(Path(v["source"]), v["content_hash"]) for v in run.result["verified_sources"]]

    async def clear() -> None:
        try:
            run.clear_result = await clear_sources(
                items, allowed_roots=allowed_roots, second_copy_root=run.backup_root
            )
        finally:
            run.clear_status = "done"

    _tasks.spawn(clear())
    return run


async def _drive(run: ImportRun, scan: ScanResult, destination_root: Path | None) -> None:
    def on_progress(p: Progress) -> None:
        run.progress = p

    started = time.monotonic()
    try:
        run.result = await IngestOrchestrator().ingest(
            scan, run.project_id, destination_root=destination_root, on_progress=on_progress
        )
        # Before "done", so nobody can see a finished import whose second copy is not yet known.
        await _launch_backup(run)
        run.status = "done"
    except asyncio.CancelledError:
        run.status = "failed"
        run.error = {"code": "INTERRUPTED", "message": "import interrompu"}
        raise
    except KMError as exc:
        run.status = "failed"
        run.error = {"code": exc.code, "message": exc.message}
    except Exception as exc:
        logger.exception("Import run {} failed: {}", run.id, exc)
        run.status = "failed"
        run.error = {"code": "INTERNAL_ERROR", "message": str(exc)[:300] or "import échoué"}
    await announce(_outcome(run), time.monotonic() - started)


def _outcome(run: ImportRun) -> str:
    result = run.result
    if run.status == "failed" or result is None:
        return "L'import a échoué. Ouvre l'app pour voir la raison."
    if result["cancelled"] or result["failed"]:
        return f"Import incomplet : {result['persisted']} fichier(s) en sécurité, le reste est à relancer."
    if run.backup_root is not None:
        return f"Import terminé : {result['persisted']} fichier(s). La deuxième copie démarre."
    return f"Import terminé et vérifié : {result['persisted']} fichier(s)."


async def _launch_backup(run: ImportRun) -> None:
    """Its failure must never turn a successful import into a failed one."""
    if run.backup_root is None:
        return
    if run.result is not None and run.result["cancelled"]:
        run.backup_error = "import annulé"
        return
    try:
        await second_copy.start(run.project_id, run.backup_root, queue=True)
        run.backup_launched = True
    except KMError as exc:
        run.backup_error = exc.message


def list_runs() -> list[dict[str, Any]]:
    """Most recent first."""
    return [r.to_dict() for r in reversed(_runs.values())]


async def shutdown(grace_sec: float = 5.0) -> None:
    """Stop at a group boundary if that is quick, otherwise abort: the copier removes its .kmtmp."""
    ingest.cancel_all()
    await _tasks.shutdown(grace_sec)


def _forget_old() -> None:
    finished = [r.id for r in _runs.values() if r.status != "running" and r.clear_status != "running"]
    for run_id in finished[: max(0, len(finished) - _KEEP_FINISHED)]:
        del _runs[run_id]
