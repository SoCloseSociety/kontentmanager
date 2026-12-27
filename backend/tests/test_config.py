"""Config must survive a corrupt file (crash mid-save) without blocking startup."""

from __future__ import annotations

from app.core import config as config_mod
from app.core import paths


def test_corrupt_config_falls_back_to_defaults() -> None:
    p = paths.config_path()
    p.write_text("{ this is not valid json", encoding="utf-8")
    cfg = config_mod.load()  # must not raise
    assert cfg.cloud_enabled is False
    assert cfg.library_root  # rewritten with a sane default
    # The file is now valid JSON again.
    cfg2 = config_mod.load()
    assert cfg2.library_root == cfg.library_root


def test_save_is_atomic_roundtrip() -> None:
    cfg = config_mod.load()
    cfg.sound_enabled = False
    config_mod.save(cfg)
    assert config_mod.load().sound_enabled is False


def test_unknown_log_level_does_not_reset_the_config() -> None:
    """loguru raises on an unknown level at boot; the rest of the config must survive the repair."""
    paths.config_path().write_text('{"library_root": "/keep/me", "log_level": "verbose"}', encoding="utf-8")
    cfg = config_mod.load()
    assert (cfg.log_level, cfg.library_root) == ("INFO", "/keep/me")
