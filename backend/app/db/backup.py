"""Daily DB backup, last 7 kept. Uses the SQLite online backup API, no external dep."""

from __future__ import annotations

import os
import sqlite3
from datetime import date
from pathlib import Path

from app.core import paths
from app.core.logger import logger


def run_daily_backup() -> Path | None:
    db = paths.db_path()
    if not db.exists():
        return None
    today = date.today().isoformat()
    target = paths.backups_dir() / f"{today}.sqlite"
    if target.exists():
        return target
    # A plain file copy of a WAL database misses committed rows still living in the -wal file. The
    # online backup API produces one consistent file with the WAL content folded in.
    # Written aside then renamed: an interrupted backup must not pass for today's good one.
    tmp = target.with_suffix(".sqlite.tmp")
    tmp.unlink(missing_ok=True)
    try:
        src = sqlite3.connect(str(db))
        try:
            dst = sqlite3.connect(str(tmp))
            try:
                src.backup(dst)
            finally:
                dst.close()
        finally:
            src.close()
        os.replace(tmp, target)
    except (sqlite3.Error, OSError) as exc:
        # A failed backup (full disk) is worth a loud log, not an app that refuses to start.
        logger.error("DB backup failed: {}", exc)
        tmp.unlink(missing_ok=True)
        return None
    logger.info("DB backup written to {}", target)
    _rotate(keep=7)
    return target


def _rotate(keep: int) -> None:
    # By count, not by age: after two weeks without opening the app, an age rule would delete every
    # older backup and keep only the one just taken.
    dated: list[tuple[date, Path]] = []
    for f in paths.backups_dir().glob("*.sqlite"):
        try:
            dated.append((date.fromisoformat(f.stem), f))
        except ValueError:
            continue
    for _, f in sorted(dated, reverse=True)[keep:]:
        f.unlink(missing_ok=True)
