"""Runtime configuration. Loads/saves JSON from ~/Library/Application Support/KontentManager/config.json."""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field, field_validator

from app.core import paths
from app.core.logger import logger

LOG_LEVELS = ("DEBUG", "INFO", "WARNING", "ERROR")


class AppConfig(BaseModel):
    """User-configurable settings. Safe defaults if file absent."""

    library_root: str = Field(default_factory=lambda: str(paths.default_library_root()))
    log_level: str = Field(default="INFO")
    sound_enabled: bool = Field(default=True)
    haptic_enabled: bool = Field(default=True)
    notifications_enabled: bool = Field(default=True)
    # Kept here and not in the browser: the port changes at every launch, and localStorage with it.
    theme: Literal["system", "dark", "light"] = Field(default="system")
    check_updates_manually: bool = Field(default=False)
    # Cloud upload (rclone) is the one feature that leaves the machine. Off by default; nothing is
    # ever uploaded unless the user enables this and explicitly triggers an upload.
    cloud_enabled: bool = Field(default=False)

    @field_validator("log_level")
    @classmethod
    def _known_level(cls, value: str) -> str:
        # Fall back instead of rejecting: loguru raises on an unknown level at boot, and rejecting
        # would reset the user's whole config (library_root included) over a cosmetic field.
        return value.upper() if value.upper() in LOG_LEVELS else "INFO"


def load() -> AppConfig:
    p: Path = paths.config_path()
    if not p.exists():
        cfg = AppConfig()
        save(cfg)
        return cfg
    try:
        raw = json.loads(p.read_text(encoding="utf-8"))
        return AppConfig.model_validate(raw)
    except (json.JSONDecodeError, ValueError, OSError) as exc:
        # A truncated/corrupt config (e.g. crash mid-save) must not block startup. Fall back to
        # defaults and rewrite a clean file, keeping the broken one so library_root can be recovered.
        logger.warning("Config unreadable ({}); resetting to defaults", exc)
        try:
            os.replace(p, p.with_suffix(".json.corrupt"))
        except OSError:
            pass
        cfg = AppConfig()
        save(cfg)
        return cfg


def save(cfg: AppConfig) -> None:
    # Write to a temp file then atomically replace, so a crash mid-write never leaves a partial JSON.
    target = paths.config_path()
    tmp = target.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(cfg.model_dump(), indent=2, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp, target)
