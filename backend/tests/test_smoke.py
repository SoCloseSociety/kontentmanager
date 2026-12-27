"""Smoke tests. Wired in Phase 0 so CI is non-empty from day one."""

from __future__ import annotations

from app.server import create_app
from httpx import ASGITransport, AsyncClient


async def test_health_ok() -> None:
    app = create_app()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://127.0.0.1") as client:
        resp = await client.get("/api/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body["error"] is None
    assert body["data"]["status"] == "ok"
