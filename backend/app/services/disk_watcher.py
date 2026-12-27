"""DiskArbitration watcher (macOS). Falls back to polling /Volumes/ when pyobjc is absent
(ex: CI linux, tests). Emits events via the shared bus.

Design notes:
- Events are debounced 300ms to ignore flapping adapters. See ADR 003.
- Ignore the boot volume, small volumes (< 100 MB) and Time Machine snapshots.
"""

from __future__ import annotations

import asyncio
import platform
import time
from pathlib import Path
from typing import Any

from app.core.logger import logger
from app.services.events import bus

MIN_SIZE_BYTES = 100 * 1024 * 1024


class DiskWatcher:
    def __init__(self) -> None:
        self._cards: dict[str, dict[str, Any]] = {}
        self._task: asyncio.Task[None] | None = None
        self._last_event_at: dict[str, float] = {}

    def snapshot(self) -> list[dict[str, Any]]:
        # Copies: callers decorate these dicts and must not write into the watcher's state.
        return [dict(c) for c in self._cards.values()]

    def find(self, volume_uuid: str) -> dict[str, Any] | None:
        """The connected volume, or None if it is unplugged or not mounted."""
        card = self._cards.get(volume_uuid)
        return dict(card) if card and card.get("mount_point") else None

    async def start(self) -> None:
        if self._task is not None:
            return
        if platform.system() != "Darwin":
            logger.warning("DiskWatcher: non-macOS, using poll fallback on /Volumes/")
            self._task = asyncio.create_task(self._poll_loop())
            return
        try:
            from app.services.disk_watcher_darwin import run_native_loop

            self._task = asyncio.create_task(run_native_loop(self._on_change))
        except Exception as exc:
            logger.warning("DiskArbitration not available ({}), falling back to poll", exc)
            self._task = asyncio.create_task(self._poll_loop())

    async def stop(self) -> None:
        if self._task is None:
            return
        self._task.cancel()
        try:
            await self._task
        except asyncio.CancelledError:
            pass
        self._task = None

    async def _on_change(self, kind: str, info: dict[str, Any]) -> None:
        """Callback invoked by the native loop. kind in {'appeared', 'disappeared'}."""
        uuid = info.get("volume_uuid")
        if not uuid:
            return
        # Debounce per (uuid, kind) so a quick unplug-then-replug is not swallowed as one bounce;
        # only repeated same-direction events within 300ms are coalesced.
        now = time.monotonic()
        key = f"{uuid}:{kind}"
        last = self._last_event_at.get(key, 0)
        if now - last < 0.3:
            return
        self._last_event_at[key] = now

        if kind == "appeared":
            if not _should_track(info):
                return
            self._cards[uuid] = info
            await bus.publish("card.plugged", info)
            logger.info("Card plugged: {} ({})", info.get("volume_name"), uuid)
        else:
            prev = self._cards.pop(uuid, None)
            await bus.publish("card.unplugged", prev or {"volume_uuid": uuid})
            logger.info("Card unplugged: {}", uuid)

    async def _poll_loop(self) -> None:
        """Fallback polling. Used in CI and when pyobjc isn't importable."""
        seen: set[str] = set()
        while True:
            current: set[str] = set()
            try:
                for p in Path("/Volumes").iterdir():
                    try:
                        if not p.is_dir():
                            continue
                        info = {
                            "volume_uuid": f"fake-{p.name}",
                            "volume_name": p.name,
                            "device_model": "unknown",
                            "filesystem": "unknown",
                            "size_bytes": None,
                            "mount_point": str(p),
                        }
                        current.add(str(info["volume_uuid"]))
                        if info["volume_uuid"] not in seen and _should_track(info):
                            await self._on_change("appeared", info)
                    except OSError:
                        continue
            except FileNotFoundError:
                pass
            for gone in seen - current:
                await self._on_change("disappeared", {"volume_uuid": gone})
            seen = current
            await asyncio.sleep(2.0)


def _should_track(info: dict[str, Any]) -> bool:
    name = info.get("volume_name") or ""
    if any(token in name for token in ("Macintosh HD", "com.apple.", "Recovery", "Preboot")):
        return False
    size = info.get("size_bytes")
    if size is not None and size < MIN_SIZE_BYTES:
        return False
    return True


disk_watcher = DiskWatcher()
