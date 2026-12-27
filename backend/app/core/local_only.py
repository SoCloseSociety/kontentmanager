"""ASGI guard: only the app's own window may talk to the local server.

Binding to 127.0.0.1 keeps other machines out, not other web pages: any site open in a browser on
this Mac can send requests to a loopback port. CORS stops it from reading HTTP answers, but not from
firing body-less POSTs (eject, cancel, delete) nor from opening /ws, which CORS does not cover and
which streams file names. DNS rebinding bypasses CORS altogether. Two checks close all of that:
  - Host must be a loopback name (defeats rebinding);
  - Origin, when the browser sends one, must be the app itself (defeats cross-site requests).
Clients that send no Origin (curl, scripts) are unaffected: they already run as the user.
"""

from __future__ import annotations

from starlette.datastructures import Headers
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

_LOOPBACK = {"127.0.0.1", "localhost"}


class LocalOnlyMiddleware:
    def __init__(self, app: ASGIApp, extra_origins: tuple[str, ...] = ()) -> None:
        self._app = app
        self._extra = set(extra_origins)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] not in ("http", "websocket") or self._allowed(Headers(scope=scope)):
            await self._app(scope, receive, send)
            return
        if scope["type"] == "websocket":
            await send({"type": "websocket.close", "code": 1008})
            return
        body = {
            "data": None,
            "error": {"code": "FORBIDDEN_ORIGIN", "message": "requête refusée : origine non locale", "details": None},
        }
        await JSONResponse(body, status_code=403)(scope, receive, send)

    def _allowed(self, headers: Headers) -> bool:
        host = headers.get("host", "")
        if host.rsplit(":", 1)[0] not in _LOOPBACK:
            return False
        origin = headers.get("origin")
        return origin is None or origin == f"http://{host}" or origin in self._extra
