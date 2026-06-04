"""Project manager: create, slug collisions, soft delete, restore, merge."""

from __future__ import annotations

import pytest
from app.api.schemas import ProjectCreate
from app.db.session import init_db
from app.services.project_manager import ProjectManager


@pytest.mark.asyncio
async def test_create_and_slug_collision() -> None:
    await init_db()
    pm = ProjectManager()
    a = await pm.create(ProjectCreate(name="Sunset Villa"))
    b = await pm.create(ProjectCreate(name="Sunset Villa"))
    assert a.slug == "sunset-villa"
    assert b.slug == "sunset-villa-2"


@pytest.mark.asyncio
async def test_soft_delete_and_restore() -> None:
    await init_db()
    pm = ProjectManager()
    p = await pm.create(ProjectCreate(name="Harbor Studio"))
    assert await pm.soft_delete(p.id) is True
    visible = await pm.list_projects(include_deleted=False)
    assert p.id not in [v.id for v in visible]
    assert await pm.restore(p.id) is True
    visible = await pm.list_projects(include_deleted=False)
    assert p.id in [v.id for v in visible]
