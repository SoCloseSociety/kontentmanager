"""Tasks that outlive the request that started them, but not the app."""

from __future__ import annotations

import asyncio
from collections.abc import Coroutine
from typing import Any

from app.utils.keep_awake import keep_awake


async def _awake(coro: Coroutine[Any, Any, None]) -> None:
    with keep_awake():
        await coro


class TaskSet:
    def __init__(self) -> None:
        # asyncio only keeps weak references: an unreferenced task can vanish mid-flight.
        self._tasks: set[asyncio.Task[None]] = set()

    def spawn(self, coro: Coroutine[Any, Any, None]) -> None:
        task = asyncio.create_task(_awake(coro))
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)

    async def shutdown(self, grace_sec: float = 5.0) -> None:
        """Let tasks reach a clean stop if that is quick, otherwise cancel them."""
        if not self._tasks:
            return
        _, pending = await asyncio.wait(set(self._tasks), timeout=grace_sec)
        for task in pending:
            task.cancel()
        if pending:
            await asyncio.wait(pending, timeout=grace_sec)
