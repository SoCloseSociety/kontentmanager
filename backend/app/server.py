"""FastAPI factory. Bind strictly 127.0.0.1 on a random port."""

from __future__ import annotations

import asyncio
import socket
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager, closing
from pathlib import Path
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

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
from app.core.logger import logger
from app.db.backup import run_daily_backup
from app.db.session import init_db
from app.services.copier import cleanup_orphan_tmps
from app.services.disk_watcher import disk_watcher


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

        run_daily_backup()
        from app.services import destinations as destinations_mod

        # Sweep the internal library plus every mounted external destination: a crash mid-offload to
        # an external drive leaves .kmtmp orphans the library-only sweep would never reach.
        sweep_roots = [Path(config_mod.load().library_root)]
        try:
            sweep_roots += [Path(str(d["path"])) for d in destinations_mod.list_destinations()]
        except Exception as exc:  # destination enumeration must never block startup
            logger.warning("Destination sweep enumeration failed: {}", exc)
        await cleanup_orphan_tmps(*sweep_roots)
        from app.services.compression import compression_service

        await compression_service.requeue_orphans()
        await disk_watcher.start()
        compression_worker = asyncio.create_task(compression_service.run_forever())
        logger.info("KontentManager backend started, version {}", __version__)
        yield
        compression_worker.cancel()
        try:
            await compression_worker
        except asyncio.CancelledError:
            pass
        await disk_watcher.stop()

    app = FastAPI(title="KontentManager", version=__version__, lifespan=lifespan)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=["http://127.0.0.1:5173", "http://localhost:5173"],
        allow_methods=["*"],
        allow_headers=["*"],
        allow_credentials=False,
    )

    @app.exception_handler(KMError)
    async def km_error_handler(_: Request, exc: KMError) -> JSONResponse:
        return JSONResponse(status_code=exc.status, content=err(exc.code, exc.message, exc.details))

    @app.exception_handler(RequestValidationError)
    async def validation_handler(_: Request, exc: RequestValidationError) -> JSONResponse:
        return JSONResponse(status_code=422, content=err("VALIDATION_FAILED", "validation failed", exc.errors()))

    @app.exception_handler(Exception)
    async def unhandled_handler(_: Request, exc: Exception) -> JSONResponse:
        # Anything not modelled as a KMError must still come back in the {data, error} envelope so the
        # frontend reads every failure the same way, instead of FastAPI's default 500 HTML/JSON shape.
        logger.exception("Unhandled error: {}", exc)
        return JSONResponse(status_code=500, content=err("INTERNAL_ERROR", "internal error"))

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
            return FileResponse(frontend_dist / "index.html")

    return app
