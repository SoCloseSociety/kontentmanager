"""Project manager: create, slug collisions, soft delete, restore, merge."""

from __future__ import annotations

import pytest
from app.api.schemas import ClientCreate, ProjectCreate, ProjectUpdate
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


async def test_update_clears_null_fields_but_never_mandatory_ones() -> None:
    await init_db()
    pm = ProjectManager()
    client = await pm.create_client(ClientCreate(name="Studio"))
    p = await pm.create(ProjectCreate(name="Film", client_id=client.id, description="x"))
    out = await pm.update(p.id, ProjectUpdate(client_id=None, name=None))
    assert out is not None
    assert (out.client_id, out.name, out.description) == (None, "Film", "x")


async def test_unknown_client_and_self_merge_are_refused() -> None:
    from app.core.errors import ClientNotFoundError, ConflictError

    await init_db()
    pm = ProjectManager()
    with pytest.raises(ClientNotFoundError):
        await pm.create(ProjectCreate(name="X", client_id="cli_nope"))
    p = await pm.create(ProjectCreate(name="Solo"))
    with pytest.raises(ConflictError):
        await pm.merge(p.id, p.id)
    still = await pm.get(p.id)
    assert still is not None and still.deleted_at is None


async def test_purge_spares_recent_and_non_empty_projects() -> None:
    from datetime import timedelta

    from app.api.schemas import MappingCreate
    from app.db.models import IngestedFile, Project
    from app.db.session import get_session
    from app.utils.clock import utcnow

    await init_db()
    pm = ProjectManager()
    ids = {n: (await pm.create(ProjectCreate(name=n))).id for n in ("old", "recent", "full")}
    await pm.upsert_mapping(MappingCreate(volume_uuid="V", project_id=ids["old"]))
    async with get_session() as s:
        s.add(
            IngestedFile(
                id="f", content_hash="h", partial_hash="p", size_bytes=1, original_name="a",
                dest_path="/a", project_id=ids["full"],
            )
        )
        for name, days in (("old", 40), ("recent", 5), ("full", 40)):
            row = await s.get(Project, ids[name])
            assert row is not None
            row.deleted_at = utcnow() - timedelta(days=days)
        await s.commit()
    assert await pm.purge_expired_trash() == 1
    assert await pm.get(ids["old"]) is None
    assert await pm.get(ids["recent"]) is not None and await pm.get(ids["full"]) is not None
