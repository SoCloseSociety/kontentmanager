"""Second copy on another disk, integrity check and ASC MHL export."""

from __future__ import annotations

import asyncio
import xml.etree.ElementTree as ET
from collections.abc import AsyncIterator
from pathlib import Path

import pytest
from app.api.schemas import ProjectCreate
from app.core import config, paths
from app.db.models import FileCopy, IngestedFile
from app.db.session import get_session, init_db
from app.server import create_app
from app.services import import_runs, integrity, manifest, second_copy
from app.services.compression import CompressionService
from app.services.disk_watcher import disk_watcher
from app.services.project_manager import ProjectManager
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select

CLIP = Path("PRIVATE/M4ROOT/CLIP")


@pytest.fixture(autouse=True)
def _fresh() -> None:
    import_runs._runs.clear()
    second_copy._runs.clear()
    second_copy._locks.clear()
    integrity._current = None


@pytest.fixture
async def api() -> AsyncIterator[AsyncClient]:
    await init_db()
    transport = ASGITransport(app=create_app(), raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://127.0.0.1:4242") as c:
        yield c


def _mount(monkeypatch: pytest.MonkeyPatch, uuid: str, path: Path) -> Path:
    path.mkdir(parents=True, exist_ok=True)
    monkeypatch.setitem(
        disk_watcher._cards, uuid, {"volume_uuid": uuid, "volume_name": path.name, "mount_point": str(path)}
    )
    return path


@pytest.fixture
def card(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    mount = _mount(monkeypatch, "V1", tmp_path / "CARD")
    clip = mount / CLIP
    clip.mkdir(parents=True)
    (clip / "C0001.MP4").write_bytes(b"one" * 1000)
    (clip / "C0001M01.XML").write_bytes(b"<one/>")
    (clip / "C0002.MP4").write_bytes(b"two" * 1000)
    return mount


@pytest.fixture
def drive(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    mount = _mount(monkeypatch, "D1", tmp_path / "BACKUP")
    # Everything under tmp_path shares one real disk.
    monkeypatch.setattr(second_copy, "same_disk", lambda a, b: (mount in [a, *a.parents]) == (mount in [b, *b.parents]))
    return mount / "KontentManager"


async def _project() -> str:
    return (await ProjectManager().create(ProjectCreate(name="Mariage Léa"))).id


async def _import(api: AsyncClient, project: str, backup: Path | None = None, volume: str = "V1") -> dict:  # type: ignore[type-arg]
    body = {"volume_uuid": volume, "project_id": project, "include_other": True}
    if backup is not None:
        body["backup_root"] = str(backup)
    started = (await api.post("/api/ingest/start", json=body)).json()
    assert started["error"] is None, started
    return await _settled(api, started["data"]["id"])


async def _settled(api: AsyncClient, run_id: str) -> dict:  # type: ignore[type-arg]
    for _ in range(300):
        run = next(r for r in (await api.get("/api/ingest/runs")).json()["data"] if r["id"] == run_id)
        if run["status"] != "running" and (run["backup"] or {}).get("status") != "running" and run["clear_status"] != "running":
            return run
        await asyncio.sleep(0.02)
    raise AssertionError(run)


async def _checked(api: AsyncClient, project: str | None = None) -> dict:  # type: ignore[type-arg]
    assert (await api.post("/api/library/check", json={"project_id": project})).json()["error"] is None
    for _ in range(300):
        state = (await api.get("/api/library/check")).json()["data"]
        if state["status"] != "running":
            return state
        await asyncio.sleep(0.02)
    raise AssertionError(state)


def _media(root: Path) -> dict[str, bytes]:
    return {str(p.relative_to(root)): p.read_bytes() for p in root.rglob("*") if p.is_file() and "ascmhl" not in p.parts}


async def test_import_with_second_copy_mirrors_the_tree(api: AsyncClient, card: Path, drive: Path) -> None:
    project = await _project()
    run = await _import(api, project, drive)
    assert run["backup"]["status"] == "done" and run["backup"]["copied"] == 3, run
    assert _media(drive) == _media(paths.default_library_root())
    data = (await api.get("/api/library/protection", params={"project_id": project})).json()["data"]
    assert (data["protected"], data["total"]) == (3, 3)


async def test_two_cards_of_one_project_are_both_copied(
    api: AsyncClient, card: Path, drive: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    other = _mount(monkeypatch, "V2", tmp_path / "CARD2") / CLIP
    other.mkdir(parents=True)
    (other / "C0001.MP4").write_bytes(b"other camera" * 500)
    project = await _project()
    runs = await asyncio.gather(_import(api, project, drive), _import(api, project, drive, "V2"))
    assert [r["backup"]["status"] for r in runs] == ["done", "done"], runs
    assert _media(drive) == _media(paths.default_library_root())
    assert len(_media(drive)) == 4


async def test_same_disk_and_unknown_folder_are_refused(api: AsyncClient, card: Path, tmp_path: Path) -> None:
    project = await _project()
    body = {"volume_uuid": "V1", "project_id": project}
    for root, code in (
        (paths.default_library_root() / "copie", "SAME_DISK"),
        (card / "copie", "INVALID_DESTINATION"),
        (tmp_path / "elsewhere", "INVALID_DESTINATION"),
    ):
        answer = (await api.post("/api/ingest/start", json={**body, "backup_root": str(root)})).json()
        assert answer["error"]["code"] == code
    assert import_runs.list_runs() == []
    # The blocking variant has no second copy: better refuse than ignore the request.
    answer = (await api.post("/api/ingest/run", json={**body, "backup_root": str(tmp_path)})).json()
    assert answer["error"]["code"] == "UNSUPPORTED"


async def test_card_is_not_freed_without_its_second_copy(api: AsyncClient, card: Path, drive: Path) -> None:
    drive.parent.chmod(0o500)
    try:
        run = await _import(api, await _project(), drive)
    finally:
        drive.parent.chmod(0o700)
    # The import itself is untouched by the failure of the second disk.
    assert run["result"]["persisted"] == 3 and run["backup"]["status"] == "failed", run
    refused = await api.post(f"/api/ingest/runs/{run['id']}/clear-source")
    assert refused.status_code == 409
    assert len(list((card / CLIP).iterdir())) == 3

    # Retrying the second copy alone unlocks the card.
    body = {"project_id": run["project_id"], "destination_root": str(drive)}
    assert (await api.post("/api/library/backup", json=body)).json()["error"] is None
    assert (await _settled(api, run["id"]))["backup"]["status"] == "done"
    await api.post(f"/api/ingest/runs/{run['id']}/clear-source")
    assert (await _settled(api, run["id"]))["clear_result"]["deleted"] == 3


async def test_files_already_on_the_backup_disk_do_not_count_as_protected(
    api: AsyncClient, card: Path, drive: Path
) -> None:
    project = await _project()
    body = {"volume_uuid": "V1", "project_id": project, "destination_root": str(drive), "include_other": True}
    started = (await api.post("/api/ingest/start", json={**body, "subpaths": [str(CLIP / "C0001.MP4")]})).json()
    await _settled(api, started["data"]["id"])
    refused = await api.post("/api/library/backup", json={"project_id": project, "destination_root": str(drive)})
    assert refused.json()["error"]["code"] == "SAME_DISK"

    run = await _import(api, project, drive)
    assert (run["backup"]["copied"], run["backup"]["failed"]) == (1, 0)
    assert await second_copy.protection(project) == {"total": 3, "protected": 1}


async def test_recompression_invalidates_the_previous_copy(api: AsyncClient, card: Path, drive: Path) -> None:
    project = await _project()
    await _import(api, project, drive)
    clip = next(paths.default_library_root().rglob("C0002.MP4"))
    clip.write_bytes(b"new encode")
    await CompressionService()._index_output(clip, clip.stat().st_size, {}, "")
    assert (await second_copy.protection(project))["protected"] == 2


async def test_damaged_copies_block_the_deletion_of_the_original(api: AsyncClient, card: Path, drive: Path) -> None:
    run = await _import(api, await _project(), drive)
    # Same size, one flipped byte: only a full read can tell.
    backup_clip = next(drive.rglob("C0001.MP4"))
    backup_clip.write_bytes(b"X" + backup_clip.read_bytes()[1:])
    library_clip = next(paths.default_library_root().rglob("C0002.MP4"))
    library_clip.write_bytes(b"X" + library_clip.read_bytes()[1:])
    await api.post(f"/api/ingest/runs/{run['id']}/clear-source")
    run = await _settled(api, run["id"])
    assert run["clear_result"] == {"deleted": 1, "skipped": 2, "failed": 0}
    assert {p.name for p in (card / CLIP).iterdir()} == {"C0001.MP4", "C0002.MP4"}


async def test_check_reports_then_a_new_backup_heals_the_copy(api: AsyncClient, card: Path, drive: Path) -> None:
    project = await _project()
    await _import(api, project, drive)
    assert (await _checked(api))["ok"] == 6
    damaged = next(drive.rglob("C0001.MP4"))
    damaged.write_bytes(b"X" + damaged.read_bytes()[1:])
    next(drive.rglob("C0002.MP4")).unlink()

    state = await _checked(api, project)
    assert (state["ok"], state["corrupted"], state["missing"]) == (4, 1, 1)
    assert {(p["name"], p["state"], p["where"]) for p in state["problems"]} == {
        ("C0001.MP4", "corrupted", "copy"),
        ("C0002.MP4", "missing", "copy"),
    }
    info = (await api.get("/api/library/protection", params={"project_id": project})).json()["data"]
    assert info["protected"] == 1 and info["last_check"]["problems"] == 2

    body = {"project_id": project, "destination_root": str(drive)}
    assert (await api.post("/api/library/backup", json=body)).json()["error"] is None
    while (await api.get("/api/library/backup")).json()["data"][0]["status"] == "running":
        await asyncio.sleep(0.02)
    healed = await _checked(api, project)
    assert (healed["ok"], healed["problems"]) == (6, [])


async def test_rotten_library_file_is_never_propagated(api: AsyncClient, card: Path, drive: Path) -> None:
    project = await _project()
    await _import(api, project)
    clip = next(paths.default_library_root().rglob("C0001.MP4"))
    clip.write_bytes(b"X" + clip.read_bytes()[1:])
    run = await second_copy.start(project, drive)
    while run.status == "running":
        await asyncio.sleep(0.02)
    assert (run.status, run.copied, run.failed) == ("done", 1, 2)
    assert [p.name for p in drive.rglob("*") if p.is_file()] == ["C0002.MP4"]
    async with get_session() as s:
        assert len((await s.execute(select(FileCopy))).all()) == 1


def test_unplugged_drive_is_not_a_lost_file() -> None:
    assert integrity.is_offline(Path("/Volumes/KM_NOT_PLUGGED/KontentManager/a.mp4"))
    assert not integrity.is_offline(Path("/Users/nobody/a.mp4"))


def test_c4_matches_the_published_vector() -> None:
    # https://github.com/avalanche-io/c4 documents the ID of the empty input.
    assert manifest.c4_id(b"") == (
        "c459dsjfscH38cYeXXYogktxf4Cd9ibshE3BHUo6a58hBXmRQdZrAkZzsWcbWtDg5oQstpDuni4Hirj75GEmTc1sFT"
    )


async def test_manifest_grows_by_generations(api: AsyncClient, card: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    project = await _project()
    await _import(api, project)
    first = await manifest.export_project(project)
    assert first["added"] == 3
    folder = Path(config.load().library_root) / "Sans client" / "Mariage Léa" / "ascmhl"
    [gen1] = folder.glob("*.mhl")
    before = gen1.read_bytes()
    listed = {e.text for e in ET.parse(gen1).iterfind(f".//{{{manifest.NS}}}hash/{{{manifest.NS}}}path")}
    assert {str(p).rsplit("/", 1)[1] for p in listed} == {"C0001.MP4", "C0001M01.XML", "C0002.MP4"}

    assert (await manifest.export_project(project))["added"] == 0
    (card / CLIP / "C0003.MP4").write_bytes(b"three" * 1000)
    await _import(api, project)
    assert (await manifest.export_project(project))["added"] == 1
    assert gen1.read_bytes() == before
    chain = ET.parse(folder / "ascmhl_chain.xml").getroot()
    digests = [e.findtext(f"{{{manifest.CHAIN_NS}}}c4") for e in chain]
    assert digests == [manifest.c4_id(p.read_bytes()) for p in sorted(folder.glob("*.mhl"))]
    async with get_session() as s:
        hashes = set((await s.execute(select(IngestedFile.content_hash))).scalars())
    csv_text = next(folder.glob("releve_*.csv")).read_text("utf-8-sig")
    assert all(h in csv_text for h in hashes)


def test_csv_neutralises_formulas() -> None:
    assert manifest._plain("=HYPERLINK(1).MP4").startswith("'=")
    assert manifest._plain("C0001.MP4") == "C0001.MP4"


async def _repaired(api: AsyncClient) -> dict:  # type: ignore[type-arg]
    assert (await api.post("/api/library/check/repair")).json()["error"] is None
    for _ in range(300):
        state = (await api.get("/api/library/check")).json()["data"]
        if state["repair_status"] != "running":
            return state
        await asyncio.sleep(0.02)
    raise AssertionError(state)


async def test_repair_brings_the_original_back_and_keeps_the_damaged_one(
    api: AsyncClient, card: Path, drive: Path
) -> None:
    await _import(api, await _project(), drive)
    library = paths.default_library_root()
    clip, gone = next(library.rglob("C0001.MP4")), next(library.rglob("C0002.MP4"))
    good, damaged = clip.read_bytes(), b"X" + clip.read_bytes()[1:]
    clip.write_bytes(damaged)
    gone.unlink()
    assert (await _checked(api))["corrupted"] == 1

    state = await _repaired(api)
    assert (state["repaired"], state["unrepaired"], state["problems"]) == (2, 0, [])
    assert clip.read_bytes() == good and gone.is_file()
    assert clip.with_name("C0001.MP4.abime").read_bytes() == damaged
    last = (await api.get("/api/library/protection")).json()["data"]["last_check"]
    assert last["problems"] == 0
    assert (await _checked(api))["ok"] == 6


async def test_repair_never_spreads_a_rotten_copy(api: AsyncClient, card: Path, drive: Path) -> None:
    await _import(api, await _project(), drive)
    clip = next(paths.default_library_root().rglob("C0001.MP4"))
    damaged = b"X" + clip.read_bytes()[1:]
    clip.write_bytes(damaged)
    next(drive.rglob("C0001.MP4")).write_bytes(b"Y" + damaged[1:])
    await _checked(api)
    state = await _repaired(api)
    assert (state["repaired"], state["unrepaired"]) == (0, 1)
    assert clip.read_bytes() == damaged and not clip.with_name("C0001.MP4.abime").exists()


async def test_repair_without_a_check_is_refused(api: AsyncClient) -> None:
    assert (await api.post("/api/library/check/repair")).status_code == 409


async def test_overview_endpoints(api: AsyncClient, card: Path, drive: Path) -> None:
    project = await _project()
    await _import(api, project, drive)
    [row] = (await api.get("/api/library/projects")).json()["data"]
    assert (row["project_id"], row["files"], row["protected"], len(row["covers"])) == (project, 3, 3, 2)
    assert (await api.get("/api/library/protection")).json()["data"]["total"] == 3
    [past] = (await api.get("/api/ingest/history")).json()["data"]
    assert (past["volume_name"], past["total_files"], past["status"]) == ("CARD", 3, "completed")


async def test_mac_stays_awake_only_while_working() -> None:
    from app.utils import keep_awake as ka

    with ka.keep_awake(), ka.keep_awake():
        proc = ka._proc
        assert proc is None or proc.poll() is None
    assert ka._proc is None and ka._holders == 0
    assert proc is None or proc.poll() is not None


async def test_only_long_jobs_notify(monkeypatch: pytest.MonkeyPatch) -> None:
    from app.services import notifier

    sent: list[str] = []

    async def fake(_title: str, body: str, subtitle: str | None = None) -> None:
        sent.append(body)

    monkeypatch.setattr(notifier, "notify", fake)
    await notifier.announce("court", 2)
    await notifier.announce("long", 60)
    config.save(config.load().model_copy(update={"notifications_enabled": False}))
    await notifier.announce("muet", 60)
    assert sent == ["long"]


async def test_history_does_not_call_an_import_with_failures_complete(
    api: AsyncClient, card: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.services.copier import Copier

    original = Copier.copy_group

    async def flaky(self: Copier, reqs: list) -> list:  # type: ignore[type-arg]
        if any(r.source.name == "C0002.MP4" for r in reqs):
            raise RuntimeError("read error")
        return await original(self, reqs)

    monkeypatch.setattr(Copier, "copy_group", flaky)
    run = await _import(api, await _project())
    assert run["result"]["failed"] >= 1 and run["result"]["persisted"] >= 1
    [past] = (await api.get("/api/ingest/history")).json()["data"]
    assert past["status"] == "partial"
