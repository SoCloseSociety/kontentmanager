"""Settings API: read and update the local config.json. Also exposes a privacy report."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter
from pydantic import BaseModel

from app.api.schemas import ok
from app.core import config as config_mod
from app.core import paths

router = APIRouter(prefix="/api/settings", tags=["settings"])


class SettingsUpdate(BaseModel):
    """Only these known fields can be changed; unknown keys are rejected so the config stays valid."""

    library_root: str | None = None
    log_level: str | None = None
    sound_enabled: bool | None = None
    haptic_enabled: bool | None = None
    check_updates_manually: bool | None = None
    cloud_enabled: bool | None = None


@router.get("")
async def get_settings() -> dict[str, Any]:
    return ok(config_mod.load().model_dump())


@router.patch("")
async def update_settings(payload: SettingsUpdate) -> dict[str, Any]:
    current = config_mod.load()
    merged = current.model_copy(update=payload.model_dump(exclude_none=True))
    config_mod.save(merged)
    return ok(merged.model_dump())


@router.get("/privacy")
async def privacy_report() -> dict[str, Any]:
    cloud_on = config_mod.load().cloud_enabled
    return ok(
        {
            "local_only": not cloud_on,
            "network_calls": "opt-in cloud upload (rclone) is ON" if cloud_on else "none by default",
            "paths": {
                "config": str(paths.config_path()),
                "database": str(paths.db_path()),
                "thumbnails": str(paths.thumbs_dir()),
                "logs": str(paths.logs_dir()),
                "library_root": config_mod.load().library_root,
            },
            "bundled_binaries": ["ffmpeg", "exiftool"],
            "telemetry": "none",
            "auto_update": "disabled by default",
        }
    )
