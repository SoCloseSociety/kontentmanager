"""Standard filesystem paths used by KontentManager on macOS.

Resolved lazily so tests can override the HOME env var and point to tmp dirs.
"""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path


@lru_cache(maxsize=1)
def home() -> Path:
    return Path.home()


@lru_cache(maxsize=1)
def app_support() -> Path:
    path = home() / "Library" / "Application Support" / "KontentManager"
    path.mkdir(parents=True, exist_ok=True)
    return path


@lru_cache(maxsize=1)
def logs_dir() -> Path:
    path = home() / "Library" / "Logs" / "KontentManager"
    path.mkdir(parents=True, exist_ok=True)
    return path


@lru_cache(maxsize=1)
def backups_dir() -> Path:
    path = app_support() / "backups"
    path.mkdir(parents=True, exist_ok=True)
    return path


@lru_cache(maxsize=1)
def thumbs_dir() -> Path:
    path = app_support() / "thumbs"
    path.mkdir(parents=True, exist_ok=True)
    return path


@lru_cache(maxsize=1)
def default_library_root() -> Path:
    path = home() / "Movies" / "KontentManager"
    path.mkdir(parents=True, exist_ok=True)
    return path


def db_path() -> Path:
    return app_support() / "db.sqlite"


def config_path() -> Path:
    return app_support() / "config.json"


def lockfile_path() -> Path:
    return app_support() / "app.lock"
