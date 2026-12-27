"""Shared test fixtures."""

from __future__ import annotations

from pathlib import Path

import pytest


@pytest.fixture(autouse=True)
def _isolated_home(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("HOME", str(tmp_path))
    # force the lru_cache paths module to re-resolve for each test
    from app.core import paths
    from app.db import session as db_session

    for attr in ("home", "app_support", "logs_dir", "backups_dir", "thumbs_dir", "default_library_root"):
        getattr(paths, attr).cache_clear()
    # The engine caches the resolved db_path(); rebind it to the just-overridden HOME so test
    # writes land in the tmp dir instead of the real user database.
    db_session.reset_engine()
    # A source checkout refreshes the repo's own .claude notes; tests must not rewrite them.
    from app.services import memory

    monkeypatch.setattr(memory, "PATTERNS_MD", tmp_path / "claude" / "user-patterns.md")
    yield
    db_session.reset_engine()
    for attr in ("home", "app_support", "logs_dir", "backups_dir", "thumbs_dir", "default_library_root"):
        getattr(paths, attr).cache_clear()
