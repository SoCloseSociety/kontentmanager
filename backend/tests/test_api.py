"""HTTP contract: local-only guard, error envelope, background imports, selection rules."""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
from pathlib import Path

import pytest
from app.api.schemas import ProjectCreate
from app.core import paths
from app.db.session import init_db
from app.server import create_app
from app.services import import_runs, ingest
from app.services.disk_watcher import disk_watcher
from app.services.project_manager import ProjectManager
from fastapi.testclient import TestClient
from httpx import ASGITransport, AsyncClient
from starlette.websockets import WebSocketDisconnect

BASE = "http://127.0.0.1:4242"


@pytest.fixture
async def api() -> AsyncIterator[AsyncClient]:
    await init_db()
    async with AsyncClient(transport=ASGITransport(app=create_app(), raise_app_exceptions=False), base_url=BASE) as c:
        yield c


@pytest.fixture
def card(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    mount = tmp_path / "CARD"
    clip = mount / "PRIVATE" / "M4ROOT" / "CLIP"
    clip.mkdir(parents=True)
    (clip / "C0001.MP4").write_bytes(b"one" * 1000)
    (clip / "C0001M01.XML").write_bytes(b"<one/>")
    (clip / "C0002.MP4").write_bytes(b"two" * 1000)
    monkeypatch.setitem(disk_watcher._cards, "V1", {"volume_uuid": "V1", "volume_name": "CARD", "mount_point": str(mount)})
    return mount


async def _finished(api: AsyncClient) -> dict:  # type: ignore[type-arg]
    for _ in range(200):
        [run] = (await api.get("/api/ingest/runs")).json()["data"]
        if run["status"] != "running":
            return run
        await asyncio.sleep(0.02)
    raise AssertionError("import never finished")


@pytest.fixture(autouse=True)
def _fresh_runs() -> None:
    import_runs._runs.clear()


async def test_foreign_origin_and_rebound_host_are_refused(api: AsyncClient) -> None:
    assert (await api.get("/api/health", headers={"Origin": BASE})).status_code == 200
    evil = await api.post("/api/compression/pause", headers={"Origin": "https://evil.example"})
    assert evil.status_code == 403 and evil.json()["error"]["code"] == "FORBIDDEN_ORIGIN"
    assert (await api.get("/api/projects", headers={"Host": "evil.example:4242"})).status_code == 403
    # Another local web server is not the app either.
    assert (await api.get("/api/projects", headers={"Origin": "http://127.0.0.1:9999"})).status_code == 403


def test_foreign_websocket_is_refused() -> None:
    client = TestClient(create_app(), base_url=BASE)
    with pytest.raises(WebSocketDisconnect), client.websocket_connect("/ws", headers={"Origin": "https://evil.example"}):
        pass
    with client.websocket_connect(f"{BASE.replace('http', 'ws')}/ws", headers={"Origin": BASE}):
        pass


async def test_every_error_uses_the_envelope(api: AsyncClient) -> None:
    missing = await api.get("/api/thumbnails/nope")
    assert missing.status_code == 404 and missing.json()["error"]["code"] == "NOT_FOUND"
    invalid = await api.post("/api/projects", json={"name": ""})
    assert invalid.status_code == 422 and invalid.json()["error"]["code"] == "VALIDATION_FAILED"
    assert (await api.get("/docs")).status_code == 404


async def test_background_import_brings_the_unselected_sidecar(api: AsyncClient, card: Path) -> None:
    project = await ProjectManager().create(ProjectCreate(name="P"))
    body = {"volume_uuid": "V1", "project_id": project.id, "subpaths": ["PRIVATE/M4ROOT/CLIP/C0001.MP4"]}
    started = (await api.post("/api/ingest/start", json=body)).json()
    assert started["error"] is None
    run = await _finished(api)
    assert run["status"] == "done", run
    assert run["result"]["persisted"] == 2
    assert run["progress"]["done"] == run["progress"]["total"] == 2
    assert run["progress"]["bytes_done"] == run["progress"]["bytes_total"]
    names = {p.name for p in paths.default_library_root().rglob("*") if p.is_file()}
    assert names == {"C0001.MP4", "C0001M01.XML"}


async def test_freeing_the_card_deletes_only_what_was_imported(api: AsyncClient, card: Path) -> None:
    project = await ProjectManager().create(ProjectCreate(name="P"))
    clip = card / "PRIVATE" / "M4ROOT" / "CLIP"
    await api.post(
        "/api/ingest/start",
        json={"volume_uuid": "V1", "project_id": project.id, "subpaths": ["PRIVATE/M4ROOT/CLIP/C0001.MP4"]},
    )
    run = await _finished(api)
    assert "verified_sources" not in run["result"] and run["result"]["verified_count"] == 2
    url = f"/api/ingest/runs/{run['id']}/clear-source"
    assert (await api.post(url)).json()["data"]["clear_status"] == "running"
    assert (await api.post(url)).status_code == 409  # double click
    while (run := await _finished(api))["clear_status"] != "done":
        await asyncio.sleep(0.02)
    assert run["clear_result"] == {"deleted": 2, "skipped": 0, "failed": 0}
    assert [p.name for p in clip.iterdir()] == ["C0002.MP4"]


async def test_destination_on_the_card_or_elsewhere_is_refused(api: AsyncClient, card: Path) -> None:
    project = await ProjectManager().create(ProjectCreate(name="P"))
    for dest in (str(card / "KontentManager"), "/etc"):
        r = await api.post(
            "/api/ingest/start", json={"volume_uuid": "V1", "project_id": project.id, "destination_root": dest}
        )
        assert r.json()["error"]["code"] == "INVALID_DESTINATION"


async def test_eject_refused_while_volume_is_in_use(
    api: AsyncClient, card: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setitem(ingest._cancellations, "OTHER", asyncio.Event())
    monkeypatch.setitem(ingest._active_destinations, "OTHER", card / "KontentManager")
    r = await api.post("/api/cards/V1/eject")
    assert r.json()["error"]["code"] == "IMPORT_IN_PROGRESS"


async def test_settings_reject_unusable_values(api: AsyncClient, tmp_path: Path) -> None:
    for payload in ({"library_root": "relative/dir"}, {"library_root": "/dev/null/x"}, {"log_level": "LOUD"}):
        assert (await api.patch("/api/settings", json=payload)).json()["error"] is not None, payload
    good = (await api.patch("/api/settings", json={"library_root": str(tmp_path / "new")})).json()
    assert good["data"]["library_root"] == str(tmp_path / "new") and (tmp_path / "new").is_dir()


async def test_card_linked_to_a_trashed_project_reads_as_unlinked(api: AsyncClient, card: Path) -> None:
    project = await ProjectManager().create(ProjectCreate(name="P"))
    await api.post("/api/cards/mappings", json={"volume_uuid": "V1", "project_id": project.id})
    assert (await api.get("/api/cards")).json()["data"][0]["mapped_project_id"] == project.id
    assert (await api.get("/api/cards/mappings")).json()["data"][0]["volume_name"] == "CARD"
    await api.delete(f"/api/projects/{project.id}")
    assert (await api.get("/api/cards")).json()["data"][0]["mapped_project_id"] is None
    assert (await api.post("/api/cards/V1/detect")).json()["data"]["level"] != 1


async def test_symlink_out_of_the_volume_does_not_hide_the_folder(api: AsyncClient, card: Path) -> None:
    (card / "escape").symlink_to("/etc")
    listing = (await api.get("/api/cards/V1/browse")).json()
    assert [e["name"] for e in listing["data"]["entries"]] == ["PRIVATE"]
