"""DB backup must be WAL-consistent: rows committed but still in the -wal file must be captured."""

from __future__ import annotations

import sqlite3

import pytest
from app.db.backup import run_daily_backup
from app.db.models import Project
from app.db.session import get_session, init_db


@pytest.mark.asyncio
async def test_backup_captures_uncheckpointed_wal_rows() -> None:
    await init_db()
    async with get_session() as s:
        s.add(Project(id="prj_wal", name="WAL", slug="wal"))
        await s.commit()
    # No explicit checkpoint: the row lives in the -wal file, which a plain file copy would miss.
    target = run_daily_backup()
    assert target is not None
    conn = sqlite3.connect(str(target))
    try:
        count = conn.execute("select count(*) from projects where id = 'prj_wal'").fetchone()[0]
    finally:
        conn.close()
    assert count == 1


def test_rotation_keeps_the_last_seven_whatever_their_age() -> None:
    from app.core import paths
    from app.db.backup import _rotate

    for day in range(1, 11):
        (paths.backups_dir() / f"2020-01-{day:02d}.sqlite").write_bytes(b"x")
    _rotate(keep=7)
    left = sorted(p.stem for p in paths.backups_dir().glob("*.sqlite"))
    assert left == [f"2020-01-{d:02d}" for d in range(4, 11)]


@pytest.mark.asyncio
async def test_failed_backup_neither_raises_nor_leaves_a_fake_file() -> None:
    from app.core import paths

    paths.db_path().write_bytes(b"this is not a sqlite database" * 100)
    assert run_daily_backup() is None
    assert list(paths.backups_dir().iterdir()) == []


@pytest.mark.asyncio
async def test_dedup_index_is_added_to_an_older_database() -> None:
    await init_db()
    from app.core import paths

    def names() -> set[str]:
        with sqlite3.connect(paths.db_path()) as c:
            return {r[0] for r in c.execute("select name from sqlite_master where type='index'")}

    with sqlite3.connect(paths.db_path()) as c:
        c.execute("drop index uq_files_content")
    assert "uq_files_content" not in names()
    await init_db()
    assert "uq_files_content" in names()
