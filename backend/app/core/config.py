"""Runtime configuration. Loads/saves JSON from ~/Library/Application Support/KontentManager/config.json."""

from __future__ import annotations

import json
import os
from pathlib import Path

from pydantic import BaseModel, Field

from app.core import paths
from app.core.logger import logger


class AppConfig(BaseModel):
    """User-configurable settings. Safe defaults if file absent."""

    library_root: str = Field(default_factory=lambda: str(paths.default_library_root()))
    log_level: str = Field(default="INFO")
    sound_enabled: bool = Field(default=True)
    haptic_enabled: bool = Field(default=True)
    check_updates_manually: bool = Field(default=False)
    # Cloud upload (rclone) is the one feature that leaves the machine. Off by default; nothing is
    # ever uploaded unless the user enables this and explicitly triggers an upload.
    cloud_enabled: bool = Field(default=False)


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
        # defaults and rewrite a clean file.
        logger.warning("Config unreadable ({}); resetting to defaults", exc)
        cfg = AppConfig()
        save(cfg)
        return cfg


def save(cfg: AppConfig) -> None:
    # Write to a temp file then atomically replace, so a crash mid-write never leaves a partial JSON.
    target = paths.config_path()
    tmp = target.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(cfg.model_dump(), indent=2, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp, target)
