"""Card->project mapping must serialise (CardMapping is a SQLAlchemy model, not Pydantic)."""

from __future__ import annotations

import pytest
from app.api.cards import _mapping_dict
from app.api.schemas import MappingCreate, ProjectCreate
from app.db.session import init_db
from app.services.project_manager import ProjectManager


@pytest.mark.asyncio
async def test_mapping_serialises_without_model_dump() -> None:
    await init_db()
    pm = ProjectManager()
    proj = await pm.create(ProjectCreate(name="Mapped"))
    row = await pm.upsert_mapping(MappingCreate(volume_uuid="UUID-XYZ", project_id=proj.id))

    # CardMapping has no model_dump; the API helper must serialise it.
    assert not hasattr(row, "model_dump")
    d = _mapping_dict(row)
    assert d["volume_uuid"] == "UUID-XYZ"
    assert d["project_id"] == proj.id
    assert "first_seen_at" in d  # datetime serialised to str/None
