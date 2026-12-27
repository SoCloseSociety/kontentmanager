"""Background import runs, observable by id.

Offloading a card takes minutes to hours. Holding one HTTP request open that long breaks in WebKit
(idle requests are dropped while the import silently carries on) and loses the result as soon as the
user navigates away. A run therefore lives in its own task and the UI polls its state.
"""

from __future__ import annotations

import asyncio
from collections.abc import Coroutine
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any

from app.core.errors import ConflictError, ImportInProgressError, KMError, NotFoundError
from app.core.logger import logger
from app.services import ingest
from app.services.ingest import IngestOrchestrator, Progress
from app.services.scanner import ScanResult
from app.services.source_cleaner import clear_sources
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
        }


_runs: dict[str, ImportRun] = {}
_tasks: set[asyncio.Task[None]] = set()


def start(scan: ScanResult, project_id: str, destination_root: Path | None) -> ImportRun:
    if any(r.status == "running" and r.volume_uuid == scan.volume_uuid for r in _runs.values()):
        raise ImportInProgressError("un import est déjà en cours pour ce support")
    run = ImportRun(id=new_id("run_"), volume_uuid=scan.volume_uuid, project_id=project_id)
    _runs[run.id] = run
    _spawn(_drive(run, scan, destination_root))
    _forget_old()
    return run


def _spawn(coro: Coroutine[Any, Any, None]) -> None:
    task = asyncio.create_task(coro)
    _tasks.add(task)
    task.add_done_callback(_tasks.discard)


def start_clear(run_id: str, allowed_roots: list[Path]) -> ImportRun:
    """Free the card from the files this run copied and verified. Explicit user action only."""
    run = _runs.get(run_id)
    if run is None or run.result is None:
        raise NotFoundError("import introuvable")
    if run.clear_status is not None:
        raise ConflictError("la libération de ce support a déjà été demandée")
    if ingest.is_volume_busy(run.volume_uuid):
        raise ImportInProgressError("un import est en cours pour ce support")
    run.clear_status = "running"
    items = [(Path(v["source"]), v["content_hash"]) for v in run.result["verified_sources"]]

    async def clear() -> None:
        try:
            run.clear_result = await clear_sources(items, allowed_roots=allowed_roots)
        finally:
            run.clear_status = "done"

    _spawn(clear())
    return run


async def _drive(run: ImportRun, scan: ScanResult, destination_root: Path | None) -> None:
    def on_progress(p: Progress) -> None:
        run.progress = p

    try:
        run.result = await IngestOrchestrator().ingest(
            scan, run.project_id, destination_root=destination_root, on_progress=on_progress
        )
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
        run.error = {"code": "INTERNAL_ERROR", "message": str(exc)[:300] or "import echoue"}


def list_runs() -> list[dict[str, Any]]:
    """Most recent first."""
    return [r.to_dict() for r in reversed(_runs.values())]


async def shutdown(grace_sec: float = 5.0) -> None:
    """Stop at a group boundary if that is quick, otherwise abort: the copier removes its .kmtmp."""
    if not _tasks:
        return
    ingest.cancel_all()
    _, pending = await asyncio.wait(set(_tasks), timeout=grace_sec)
    for task in pending:
        task.cancel()
    if pending:
        await asyncio.wait(pending, timeout=grace_sec)


def _forget_old() -> None:
    finished = [r.id for r in _runs.values() if r.status != "running" and r.clear_status != "running"]
    for run_id in finished[: max(0, len(finished) - _KEEP_FINISHED)]:
        del _runs[run_id]
