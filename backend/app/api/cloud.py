"""Cloud API: status, enable toggle, and explicit per-project upload via rclone.

Off by default. Upload requires both the global toggle on and an explicit call; it runs in the
background and reports progress on the event bus (visible in the Logs page).
"""

from __future__ import annotations

import asyncio
from typing import Any

from fastapi import APIRouter
from pydantic import BaseModel

from app.api.schemas import err, ok
from app.core import config as config_mod
from app.services import cloud

router = APIRouter(prefix="/api/cloud", tags=["cloud"])

# Hold references to fire-and-forget upload tasks so they are not garbage-collected mid-run.
_uploads: set[asyncio.Task[None]] = set()


class EnableRequest(BaseModel):
    enabled: bool


class UploadRequest(BaseModel):
    project_id: str
    remote: str


@router.get("/status")
async def status() -> dict[str, Any]:
    cfg = config_mod.load()
    remotes = await cloud.list_remotes() if cfg.cloud_enabled and cloud.is_available() else []
    return ok(
        {
            "enabled": cfg.cloud_enabled,
            "rclone_available": cloud.is_available(),
            "remotes": remotes,
        }
    )


@router.post("/enable")
async def enable(req: EnableRequest) -> dict[str, Any]:
    cfg = config_mod.load()
    config_mod.save(cfg.model_copy(update={"cloud_enabled": req.enabled}))
    return ok({"enabled": req.enabled})


@router.post("/upload")
async def upload(req: UploadRequest) -> dict[str, Any]:
    cfg = config_mod.load()
    if not cfg.cloud_enabled:
        return err("CLOUD_DISABLED", "envoi cloud désactivé dans les réglages")
    if not cloud.is_available():
        return err("RCLONE_MISSING", "rclone n'est pas installé")
    if not req.remote:
        return err("NO_REMOTE", "aucun compte cloud sélectionné")

    # Run in the background so the request returns immediately; progress is on the event bus.
    async def _run() -> None:
        try:
            await cloud.upload_project(req.project_id, req.remote)
        except Exception as exc:
            from app.services.events import bus

            await bus.publish("cloud.upload.failed", {"project_id": req.project_id, "error": str(exc)[:300]})

    task = asyncio.create_task(_run())
    _uploads.add(task)
    task.add_done_callback(_uploads.discard)
    return ok({"started": True})
