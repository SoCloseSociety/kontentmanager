"""WebSocket endpoint that streams EventBus events to connected clients."""

from __future__ import annotations

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app.services.events import bus

router = APIRouter()


@router.websocket("/ws")
async def ws_events(ws: WebSocket) -> None:
    await ws.accept()
    try:
        async for evt in bus.subscribe():
            await ws.send_json({"type": evt.type, "payload": evt.payload})
    except WebSocketDisconnect:
        return
