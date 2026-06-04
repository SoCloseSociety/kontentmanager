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
