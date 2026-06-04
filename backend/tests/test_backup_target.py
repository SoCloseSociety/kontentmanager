"""Per-project backup drive registration and destination marking."""

from __future__ import annotations

import pytest
from app.api.schemas import ProjectCreate
from app.db.session import init_db
from app.services.project_manager import ProjectManager


@pytest.mark.asyncio
async def test_register_and_read_backup_target() -> None:
    await init_db()
    pm = ProjectManager()
    proj = await pm.create(ProjectCreate(name="Acme Media"))

    await pm.set_backup_target(proj.id, "UUID-EXT-1", "BackupSSD")
    target = await pm.get_backup_target(proj.id)
    assert target is not None
    assert target.volume_uuid == "UUID-EXT-1"
    assert target.subpath == "KontentManager"

    # Re-register points the project at a different drive (upsert, not duplicate).
    await pm.set_backup_target(proj.id, "UUID-EXT-2", "OtherSSD")
    target = await pm.get_backup_target(proj.id)
    assert target is not None and target.volume_uuid == "UUID-EXT-2"

    await pm.clear_backup_target(proj.id)
    assert await pm.get_backup_target(proj.id) is None
