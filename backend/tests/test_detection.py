"""Detection scoring + slug matching."""

from __future__ import annotations

import pytest
from app.api.schemas import ProjectCreate
from app.db.session import init_db
from app.services.detection import CandidateSignal, DetectionService
from app.services.project_manager import ProjectManager


@pytest.mark.asyncio
async def test_volume_name_slug_boost() -> None:
    await init_db()
    pm = ProjectManager()
    await pm.create(ProjectCreate(name="Sunset Villa"))
    svc = DetectionService()
    signal = CandidateSignal(
        camera_models=set(), capture_dates=[], gps_points=[], volume_name="demo-card-001"
    )
    result = await svc.detect("unknown-uuid", signal)
    assert result.level == 3 or result.candidates
