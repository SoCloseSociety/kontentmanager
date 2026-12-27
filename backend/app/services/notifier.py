"""macOS native notifications via osascript. No external deps, no bundle required."""

from __future__ import annotations

import asyncio

from app.core import config
from app.core.logger import logger

# Below this the user is still looking at the window, which already shows the result.
_LONG_ENOUGH_SEC = 20.0


async def announce(body: str, elapsed_sec: float) -> None:
    """Tell the user a long job is over, wherever they are. Never fails the job itself."""
    if elapsed_sec < _LONG_ENOUGH_SEC or not config.load().notifications_enabled:
        return
    try:
        await notify("KontentManager", body)
    except OSError as exc:
        logger.warning("Notification failed: {}", exc)


async def notify(title: str, body: str, subtitle: str | None = None) -> None:
    script_parts = [f'display notification {_quote(body)} with title {_quote(title)}']
    if subtitle:
        script_parts.append(f"subtitle {_quote(subtitle)}")
    script = " ".join(script_parts)
    try:
        proc = await asyncio.create_subprocess_exec(
            "osascript", "-e", script,
            stdout=asyncio.subprocess.DEVNULL,
            stderr=asyncio.subprocess.DEVNULL,
        )
        await proc.wait()
    except FileNotFoundError:
        logger.debug("osascript not available, skipping notification: {} / {}", title, body)


def _quote(s: str) -> str:
    return '"' + s.replace("\\", "\\\\").replace('"', '\\"') + '"'
