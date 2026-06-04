"""In-process event bus. Producers (services) publish, consumers (WebSocket) subscribe.

Pure asyncio. No external broker.
"""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
from dataclasses import dataclass
from typing import Any


@dataclass(slots=True)
class Event:
    type: str
    payload: dict[str, Any]


class EventBus:
    def __init__(self) -> None:
        self._subscribers: set[asyncio.Queue[Event]] = set()
        self._lock = asyncio.Lock()

    async def publish(self, event_type: str, payload: dict[str, Any]) -> None:
        event = Event(type=event_type, payload=payload)
        async with self._lock:
            for q in self._subscribers:
                try:
                    q.put_nowait(event)
                except asyncio.QueueFull:
                    # A momentarily slow consumer must not be dropped from the live feed. Shed the
                    # oldest event instead so the queue keeps flowing with the most recent state.
                    try:
                        q.get_nowait()
                        q.put_nowait(event)
                    except (asyncio.QueueEmpty, asyncio.QueueFull):
                        pass

    async def subscribe(self) -> AsyncIterator[Event]:
        q: asyncio.Queue[Event] = asyncio.Queue(maxsize=256)
        async with self._lock:
            self._subscribers.add(q)
        try:
            while True:
                evt = await q.get()
                yield evt
        finally:
            async with self._lock:
                self._subscribers.discard(q)


bus = EventBus()
