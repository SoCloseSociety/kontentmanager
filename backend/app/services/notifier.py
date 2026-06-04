"""macOS native notifications via osascript. No external deps, no bundle required."""

from __future__ import annotations

import asyncio

from app.core.logger import logger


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
