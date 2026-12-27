"""WebSocket endpoint that streams EventBus events to connected clients."""

from __future__ import annotations

import asyncio
import contextlib

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app.services.events import bus

router = APIRouter()


@router.websocket("/ws")
async def ws_events(ws: WebSocket) -> None:
    await ws.accept()

    async def forward() -> None:
        async for evt in bus.subscribe():
            await ws.send_json({"type": evt.type, "payload": evt.payload})

    sender = asyncio.create_task(forward())
    try:
        # Reading is the only way to notice the client left while no event is flowing; otherwise each
        # page change would leak a subscriber until the next publish.
        while True:
            await ws.receive_text()
    except WebSocketDisconnect:
        pass
    finally:
        sender.cancel()
        with contextlib.suppress(asyncio.CancelledError, Exception):
            await sender
