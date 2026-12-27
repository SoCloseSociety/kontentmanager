"""Cloud upload is opt-in and off by default: nothing uploads unless explicitly enabled."""

from __future__ import annotations

import pytest
from app.core import config as config_mod
from app.services import cloud


def test_is_available_returns_bool() -> None:
    assert isinstance(cloud.is_available(), bool)


@pytest.mark.asyncio
async def test_upload_refused_when_disabled() -> None:
    # Default config has cloud_enabled False; uploading must be refused before any network/rclone use.
    assert config_mod.load().cloud_enabled is False
    with pytest.raises(RuntimeError, match="désactivé"):
        await cloud.upload_project("prj_whatever", "gdrive:")


@pytest.mark.asyncio
async def test_list_remotes_empty_without_rclone(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(cloud, "rclone_bin", lambda: None)
    assert await cloud.list_remotes() == []
