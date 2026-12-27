"""Settings API: read and update the local config.json. Also exposes a privacy report."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any, Literal

from fastapi import APIRouter
from pydantic import BaseModel

from app.api.schemas import err, ok
from app.core import binaries, paths
from app.core import config as config_mod

router = APIRouter(prefix="/api/settings", tags=["settings"])


class SettingsUpdate(BaseModel):
    """Only these known fields can be changed; unknown keys are rejected so the config stays valid."""

    library_root: str | None = None
    log_level: str | None = None
    sound_enabled: bool | None = None
    haptic_enabled: bool | None = None
    notifications_enabled: bool | None = None
    theme: Literal["system", "dark", "light"] | None = None
    check_updates_manually: bool | None = None
    cloud_enabled: bool | None = None


@router.get("")
async def get_settings() -> dict[str, Any]:
    return ok(config_mod.load().model_dump())


@router.patch("")
async def update_settings(payload: SettingsUpdate) -> dict[str, Any]:
    current = config_mod.load()
    changes = payload.model_dump(exclude_none=True)
    if "library_root" in changes:
        root = Path(changes["library_root"]).expanduser()
        if not root.is_absolute():
            return err("INVALID_LIBRARY_ROOT", "chemin absolu attendu, par exemple /Users/toi/Movies/KontentManager")
        try:
            root.mkdir(parents=True, exist_ok=True)
        except OSError as exc:
            return err("INVALID_LIBRARY_ROOT", f"dossier impossible à créer : {exc.strerror or exc}")
        if not os.access(root, os.W_OK):
            return err("INVALID_LIBRARY_ROOT", "dossier non accessible en écriture")
        changes["library_root"] = str(root)
    if "log_level" in changes and changes["log_level"].upper() not in config_mod.LOG_LEVELS:
        return err("INVALID_LOG_LEVEL", f"niveaux acceptés : {', '.join(config_mod.LOG_LEVELS)}")
    # Validate rather than model_copy, which would store the values unchecked.
    merged = config_mod.AppConfig.model_validate({**current.model_dump(), **changes})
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
            "tools": {name: binaries.find(name) for name in ("ffmpeg", "ffprobe", "exiftool", "rclone")},
            "telemetry": "none",
            "auto_update": "disabled by default",
        }
    )
