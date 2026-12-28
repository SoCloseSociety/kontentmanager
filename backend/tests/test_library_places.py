"""Where files live, what is already imported and the order of the library."""

from __future__ import annotations

from collections.abc import AsyncIterator
from datetime import datetime
from pathlib import Path

import pytest
from app.api import library as library_api
from app.api.schemas import ProjectCreate
from app.core import config
from app.db.models import IngestedFile
from app.db.session import get_session, init_db
from app.server import create_app
from app.services import browser, destinations, library_places, thumbnail
from app.services.disk_watcher import disk_watcher
from app.services.hasher import partial_hash
from app.services.project_manager import ProjectManager
from httpx import ASGITransport, AsyncClient
from PIL import Image


@pytest.fixture
async def api() -> AsyncIterator[AsyncClient]:
    await init_db()
    transport = ASGITransport(app=create_app(), raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://127.0.0.1:4242") as c:
        yield c


async def _add(
    name: str, dest: str, *, size: int = 10, shot: datetime | None = None, day: int = 1, digest: str | None = None, volume: str = "V1"
) -> None:
    async with get_session() as s:
        if not await ProjectManager().list_projects():
            await ProjectManager().create(ProjectCreate(name="P"))
        project = (await ProjectManager().list_projects())[0].id
        s.add(
            IngestedFile(
                id=f"fil_{name}", content_hash=name, partial_hash=digest or name, size_bytes=size, original_name=name,
                dest_path=dest, project_id=project, source_volume_uuid=volume, file_category="photo",
                capture_date=shot, ingested_at=datetime(2026, 12, day),
            )
        )
        await s.commit()


def test_files_are_grouped_by_library_folder() -> None:
    root = Path("/Users/x/New")
    places = library_places.group_by_root(
        [
            (f"{root}/C/P/D/A/a.mp4", 5),
            ("/Volumes/SSD/KontentManager/C/P/D/A/b.mp4", 50),
            ("/Volumes/SSD/KontentManager/C/Q/D/A/c.mp4", 50),
            # Two former library folders: never merged into "/" or the home folder.
            ("/Users/x/Movies/KM/C/P/D/A/e.mp4", 3),
            ("/opt/rushes/C/P/D/A/f.mp4", 1),
        ],
        root,
    )
    assert [(p["path"], p["label"], p["count"], p["bytes"]) for p in places] == [
        ("/Volumes/SSD/KontentManager", "SSD", 2, 100),
        (str(root), "Ce Mac", 1, 5),
        ("/Users/x/Movies/KM", "Ce Mac", 1, 3),
        ("/opt/rushes", "Ce Mac", 1, 1),
    ]
    # Unplugged is not missing: only a connected disk can tell a file is gone.
    assert [p["missing"] for p in places] == [0, 1, 1, 1]


def test_a_library_moved_to_a_removable_disk_is_not_this_mac(monkeypatch: pytest.MonkeyPatch) -> None:
    moved = config.load()
    moved.library_root = "/Volumes/SSD/Rushes"
    monkeypatch.setattr(config, "load", lambda: moved)
    first = destinations.list_destinations()[0]
    assert (first["kind"], first["label"]) == ("external", "SSD")
    place = library_places.group_by_root([("/Volumes/SSD/Rushes/C/a.mp4", 1)], Path("/Volumes/SSD/Rushes"))[0]
    assert (place["path"], place["kind"], place["label"]) == ("/Volumes/SSD/Rushes", "external", "SSD")


async def test_only_library_folders_can_be_opened(api: AsyncClient, monkeypatch: pytest.MonkeyPatch) -> None:
    opened: list[tuple[str, ...]] = []

    async def fake_exec(*args: str) -> None:
        opened.append(args)

    monkeypatch.setattr(library_api.asyncio, "create_subprocess_exec", fake_exec)
    root = (await api.get("/api/library/places")).json()["data"]["library_root"]
    assert root == config.load().library_root

    refused = (await api.post("/api/library/open-folder", json={"path": "/etc"})).json()
    assert refused["error"]["code"] == "INVALID_PATH" and not opened

    Path(root).mkdir(parents=True, exist_ok=True)
    assert (await api.post("/api/library/open-folder", json={"path": root})).json()["error"] is None
    assert opened == [("open", root)]


async def test_library_can_be_sorted_by_shooting_date(api: AsyncClient) -> None:
    await _add("old", "/l/old.jpg", shot=datetime(2026, 1, 1), day=3)
    await _add("recent", "/l/recent.jpg", shot=datetime(2026, 11, 1), day=1)
    await _add("undated", "/l/undated.jpg", day=2)

    async def names(sort: str) -> list[str]:
        rows = (await api.get(f"/api/library/files?sort={sort}")).json()["data"]
        return [r["original_name"] for r in rows]

    assert await names("import") == ["old", "undated", "recent"]
    assert await names("capture") == ["undated", "recent", "old"]


async def test_already_imported_is_judged_on_content(
    api: AsyncClient, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    mount, lib = tmp_path / "CARD", tmp_path / "LIB"
    same_name = {"100/DSC1.ARW": b"a" * 50, "101/DSC1.ARW": b"b" * 50, "101/DSC2.ARW": b"c" * 50, "notes.txt": b"d" * 9}
    for rel, data in same_name.items():
        (mount / rel).parent.mkdir(parents=True, exist_ok=True)
        (mount / rel).write_bytes(data)
    monkeypatch.setitem(
        disk_watcher._cards, "V1", {"volume_uuid": "V1", "volume_name": "CARD", "mount_point": str(mount)}
    )
    lib.mkdir()
    for name, data in (("one", b"a" * 50), ("two", b"c" * 50)):
        (lib / name).write_bytes(data)
        await _add(name, str(lib / name), size=50, digest=(await partial_hash(lib / name))[0], volume="OTHER")

    async def imported() -> dict[str, object]:
        data: dict[str, object] = (await api.get("/api/cards/V1/imported")).json()["data"]
        return data

    # Same name and size but other content is not imported; imported from another card still counts.
    assert await imported() == {"paths": ["100/DSC1.ARW", "101/DSC2.ARW"], "bytes": 100, "media": 2, "media_total": 3}
    (lib / "two").unlink()
    assert (await imported())["paths"] == ["100/DSC1.ARW"]
    assert browser.list_media(str(mount))["entries"][0]["mtime"] > 0


def test_photo_thumbnail_keeps_size_and_orientation(tmp_path: Path) -> None:
    src, dest = tmp_path / "big.jpg", tmp_path / "t.png"
    exif = Image.Exif()
    exif[0x0112] = 6
    Image.new("RGB", (6000, 4000), "red").save(src, exif=exif)
    thumbnail._thumb_photo(src, dest)
    with Image.open(dest) as im:
        assert im.height == thumbnail.THUMB_SIZE
        assert im.width == pytest.approx(thumbnail.THUMB_SIZE * 2 / 3, abs=2)
