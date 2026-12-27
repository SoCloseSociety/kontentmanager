"""Entrypoint: starts uvicorn in a background thread, then opens a pywebview window."""

from __future__ import annotations

import multiprocessing
import os
import sys
import threading
import time
from pathlib import Path

import uvicorn

from app.core import config as config_mod
from app.core.logger import configure_logger, logger
from app.server import create_app, pick_free_port

REPO_ROOT = Path(__file__).resolve().parents[2]
# In a frozen .app, bundled data lives under sys._MEIPASS, not the source tree.
_BASE = Path(getattr(sys, "_MEIPASS", REPO_ROOT))
FRONTEND_DIST = _BASE / "frontend" / "dist"


_STARTUP_TIMEOUT_SEC = 30.0
_SHUTDOWN_TIMEOUT_SEC = 20.0


def _start_server(port: int, frontend_dist: Path | None) -> tuple[uvicorn.Server, threading.Thread]:
    app = create_app(frontend_dist=frontend_dist)
    config = uvicorn.Config(
        app,
        host="127.0.0.1",
        port=port,
        log_level="info",
        access_log=False,
        lifespan="on",
        # The UI keeps a WebSocket open; without a limit the shutdown would wait for it forever.
        timeout_graceful_shutdown=2,
    )
    server = uvicorn.Server(config)
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    return server, thread


def _wait_until_ready(server: uvicorn.Server, thread: threading.Thread) -> bool:
    """Opening the window before the server listens shows a dead 'connection refused' page."""
    deadline = time.monotonic() + _STARTUP_TIMEOUT_SEC
    while time.monotonic() < deadline and thread.is_alive():
        if server.started:
            return True
        time.sleep(0.05)
    return bool(server.started)


def main() -> None:
    cfg = config_mod.load()
    configure_logger(level=cfg.log_level)

    from app.core import lockfile
    from app.core.errors import AnotherInstanceRunningError

    try:
        lockfile.acquire()
    except AnotherInstanceRunningError:
        logger.error("Another KontentManager instance is already running. Exiting.")
        sys.exit(1)

    dev_mode = os.environ.get("KM_DEV") == "1"
    if dev_mode:
        target_url = "http://127.0.0.1:5173"
        # Fixed port so the Vite dev proxy (see frontend/vite.config.ts) has a stable target.
        port = int(os.environ.get("KM_DEV_PORT", "8770"))
        logger.info("Dev mode: Vite serves UI on 5173, backend on {}", port)
        server, thread = _start_server(port, None)
    else:
        port = pick_free_port()
        target_url = f"http://127.0.0.1:{port}"
        frontend_dist = FRONTEND_DIST if FRONTEND_DIST.is_dir() else None
        server, thread = _start_server(port, frontend_dist)

    if not _wait_until_ready(server, thread):
        logger.error("Backend did not start; see the log above.")
        sys.exit(1)

    try:
        import webview
    except ImportError:
        logger.warning("pywebview not installed. Backend is up at {} but no window will open.", target_url)
        logger.warning("Install backend deps: uv pip install -e '.[dev]'")
        # Keep the process alive so the user can hit the API with curl during scaffolding.
        thread.join()
        return

    logger.info("Opening window pointing at {}", target_url)
    webview.create_window(
        "KontentManager",
        target_url,
        width=1280,
        height=800,
        min_size=(960, 640),
        background_color="#06080a",
    )
    webview.start()

    # The server thread is a daemon: exiting now would skip its shutdown and orphan a running ffmpeg
    # or leave a half-written copy. Let it stop its workers first.
    server.should_exit = True
    thread.join(timeout=_SHUTDOWN_TIMEOUT_SEC)


if __name__ == "__main__":
    # In a frozen .app, multiprocessing uses 'spawn' and re-executes this entry as __main__. Without
    # this guard each spawned child would re-run main() and fork-bomb the app on launch. It is a
    # no-op in the parent process and in normal (unfrozen) runs.
    multiprocessing.freeze_support()
    main()
