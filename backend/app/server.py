"""FastAPI factory. Bind strictly 127.0.0.1 on a random port."""

from __future__ import annotations

import asyncio
import os
import socket
import time
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager, closing
from pathlib import Path
from typing import Any

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import update
from starlette.exceptions import HTTPException as StarletteHTTPException

from app import __version__
from app.api import (
    cards,
    clients,
    cloud,
    compression,
    ingest,
    library,
    projects,
    settings,
    thumbnails,
    ws,
)
from app.api.schemas import err
from app.core.errors import KMError
from app.core.local_only import LocalOnlyMiddleware
from app.core.logger import logger
from app.db.backup import run_daily_backup
from app.db.models import ScanSession
from app.db.session import get_session, init_db
from app.services import import_runs, integrity, second_copy
from app.services.copier import cleanup_orphan_tmps
from app.services.disk_watcher import disk_watcher

_DEV_ORIGINS = ("http://127.0.0.1:5173", "http://localhost:5173")

# Everything the UI needs is served by this process; the browser itself enforces "no network".
_CSP = (
    "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self' data:; "
    "style-src 'self' 'unsafe-inline'; connect-src 'self' ws://127.0.0.1:* ws://localhost:*; "
    "object-src 'none'; base-uri 'none'; frame-ancestors 'none'"
)


async def _close_orphan_sessions() -> None:
    """A session still 'running' at boot means the previous run died mid-import."""
    async with get_session() as s:
        await s.execute(update(ScanSession).where(ScanSession.status == "running").values(status="interrupted"))
        await s.commit()


async def _daily_maintenance() -> None:
    """The app can stay open for days; the boot-time backup alone would then be the only one."""
    while True:
        await asyncio.sleep(3600)
        await asyncio.to_thread(run_daily_backup)


def pick_free_port() -> int:
    """Ask the kernel for a free ephemeral port bound to loopback.

    Why: hardcoded ports are a small but real attack surface on multi-user macs,
    and let two instances collide. Random ports make each boot self-contained.
    """
    with closing(socket.socket(socket.AF_INET, socket.SOCK_STREAM)) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def create_app(frontend_dist: Path | None = None) -> FastAPI:
    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        await init_db()
        from app.core import config as config_mod
        from app.services.project_manager import ProjectManager

        await asyncio.to_thread(run_daily_backup)
        await _close_orphan_sessions()
        await ProjectManager().purge_expired_trash()
        from app.services import destinations as destinations_mod

        # Sweep the internal library plus every mounted external destination: a crash mid-offload to
        # an external drive leaves .kmtmp orphans the library-only sweep would never reach.
        sweep_roots = [Path(config_mod.load().library_root)]
        try:
            sweep_roots += [Path(str(d["path"])) for d in destinations_mod.list_destinations()]
        except Exception as exc:  # destination enumeration must never block startup
            logger.warning("Destination sweep enumeration failed: {}", exc)
        # In the background: walking a large library must not delay the window.
        sweep = asyncio.create_task(cleanup_orphan_tmps(*sweep_roots, older_than=time.time()))
        from app.services.compression import compression_service

        await compression_service.requeue_orphans()
        await disk_watcher.start()
        workers = [
            sweep,
            asyncio.create_task(compression_service.run_forever()),
            asyncio.create_task(_daily_maintenance()),
        ]
        logger.info("KontentManager backend started, version {}", __version__)
        yield
        await import_runs.shutdown()
        await second_copy.shutdown()
        await integrity.shutdown()
        for worker in workers:
            worker.cancel()
        await asyncio.gather(*workers, return_exceptions=True)
        await disk_watcher.stop()

    # No /docs: Swagger UI loads its assets from a CDN, which breaks the zero-network promise.
    app = FastAPI(title="KontentManager", version=__version__, lifespan=lifespan, docs_url=None, redoc_url=None)

    # In dev the page comes from Vite and reaches us through its proxy, hence the extra origins.
    app.add_middleware(
        LocalOnlyMiddleware, extra_origins=_DEV_ORIGINS if os.environ.get("KM_DEV") == "1" else ()
    )

    @app.exception_handler(KMError)
    async def km_error_handler(_: Request, exc: KMError) -> JSONResponse:
        return JSONResponse(status_code=exc.status, content=err(exc.code, exc.message, exc.details))

    @app.exception_handler(RequestValidationError)
    async def validation_handler(_: Request, exc: RequestValidationError) -> JSONResponse:
        # jsonable_encoder: the raw errors may embed the exception object, which json cannot encode.
        details = jsonable_encoder(exc.errors(), custom_encoder={Exception: str})
        return JSONResponse(status_code=422, content=err("VALIDATION_FAILED", "requête invalide", details))

    @app.exception_handler(StarletteHTTPException)
    async def http_handler(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        code = "NOT_FOUND" if exc.status_code == 404 else "HTTP_ERROR"
        return JSONResponse(status_code=exc.status_code, content=err(code, str(exc.detail)))

    @app.exception_handler(Exception)
    async def unhandled_handler(_: Request, exc: Exception) -> JSONResponse:
        # Anything not modelled as a KMError must still come back in the {data, error} envelope so the
        # frontend reads every failure the same way, instead of FastAPI's default 500 HTML/JSON shape.
        logger.exception("Unhandled error: {}", exc)
        return JSONResponse(status_code=500, content=err("INTERNAL_ERROR", "erreur interne, détails dans les logs"))

    @app.get("/api/health")
    async def health() -> dict[str, Any]:
        return {"data": {"status": "ok", "version": __version__}, "error": None}

    @app.get("/api/hello")
    async def hello() -> dict[str, Any]:
        return {
            "data": {
                "message": "KontentManager backend is running locally.",
                "version": __version__,
            },
            "error": None,
        }

    app.include_router(projects.router)
    app.include_router(clients.router)
    app.include_router(cards.router)
    app.include_router(ingest.router)
    app.include_router(library.router)
    app.include_router(thumbnails.router)
    app.include_router(compression.router)
    app.include_router(settings.router)
    app.include_router(cloud.router)
    app.include_router(ws.router)

    if frontend_dist and frontend_dist.is_dir():
        app.mount("/assets", StaticFiles(directory=frontend_dist / "assets"), name="assets")

        @app.get("/{full_path:path}", response_model=None)
        async def spa_fallback(full_path: str) -> FileResponse | JSONResponse:
            # Unknown /api routes must stay JSON 404s, not the HTML shell, so API clients keep a
            # coherent contract instead of receiving a 200 page.
            if full_path.startswith("api/"):
                return JSONResponse(status_code=404, content=err("NOT_FOUND", "unknown endpoint"))
            return FileResponse(
                frontend_dist / "index.html",
                headers={"Content-Security-Policy": _CSP, "Cache-Control": "no-cache"},
            )

    return app
