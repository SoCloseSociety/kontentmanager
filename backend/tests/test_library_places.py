"""Where files live, what is already imported and the order of the library."""

from __future__ import annotations

import os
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
from app.services import browser, library_places, thumbnail
from app.services.disk_watcher import disk_watcher
from app.services.project_manager import ProjectManager
from httpx import ASGITransport, AsyncClient
from PIL import Image


@pytest.fixture
async def api() -> AsyncIterator[AsyncClient]:
    await init_db()
    transport = ASGITransport(app=create_app(), raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://127.0.0.1:4242") as c:
        yield c


async def _add(name: str, dest: str, *, size: int = 10, shot: datetime | None = None, day: int = 1) -> None:
    async with get_session() as s:
        if not await ProjectManager().list_projects():
            await ProjectManager().create(ProjectCreate(name="P"))
        project = (await ProjectManager().list_projects())[0].id
        s.add(
            IngestedFile(
                id=f"fil_{name}", content_hash=name, partial_hash=name, size_bytes=size, original_name=name,
                dest_path=dest, project_id=project, source_volume_uuid="V1", file_category="photo",
                capture_date=shot, ingested_at=datetime(2026, 12, day),
            )
        )
        await s.commit()


def test_files_are_grouped_by_disk() -> None:
    root = Path("/Users/x/Movies/KontentManager")
    places = library_places.group_by_disk(
        [
            (f"{root}/C/P/a.mp4", 5),
            ("/Volumes/SSD/KontentManager/C/P/b.mp4", 50),
            ("/Volumes/SSD/KontentManager/C/P/c.mp4", 50),
            ("/Volumes/SSD-2/Rushes/d.mp4", 1),
            ("/Users/x/Old/P/e.mp4", 2),
            ("/Users/x/Old/Q/f.mp4", 1),
        ],
        root,
    )
    assert [(p["path"], p["label"], p["count"], p["bytes"]) for p in places] == [
        ("/Volumes/SSD/KontentManager", "SSD", 2, 100),
        (str(root), "Ce Mac", 1, 5),
        ("/Users/x/Old", "Ce Mac", 2, 3),
        ("/Volumes/SSD-2", "SSD-2", 1, 1),
    ]
    assert not any(p["online"] for p in places)


def test_a_library_folder_on_an_external_disk_stays_whole() -> None:
    places = library_places.group_by_disk([("/Volumes/SSD/Rushes/C/a.mp4", 1)], Path("/Volumes/SSD/Rushes"))
    assert [(p["path"], p["kind"]) for p in places] == [("/Volumes/SSD/Rushes", "external")]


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


async def test_gallery_gives_the_date_and_what_is_already_imported(
    api: AsyncClient, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    mount = tmp_path / "CARD"
    mount.mkdir()
    for name in ("a.jpg", "b.jpg"):
        (mount / name).write_bytes(b"x" * 10)
        os.utime(mount / name, (1_700_000_000, 1_700_000_000))
    monkeypatch.setitem(
        disk_watcher._cards, "V1", {"volume_uuid": "V1", "volume_name": "CARD", "mount_point": str(mount)}
    )
    await _add("a.jpg", "/l/a.jpg", size=10)
    await _add("b.jpg", "/l/b.jpg", size=99)

    entries = (await api.get("/api/cards/V1/gallery")).json()["data"]["entries"]
    assert [(e["name"], e["mtime"], e["already_imported"]) for e in entries] == [
        ("a.jpg", 1_700_000_000, True),
        ("b.jpg", 1_700_000_000, False),
    ]
    assert browser.list_media(str(mount))["entries"][0]["mtime"] == 1_700_000_000


def test_photo_thumbnail_keeps_size_and_orientation(tmp_path: Path) -> None:
    src, dest = tmp_path / "big.jpg", tmp_path / "t.png"
    exif = Image.Exif()
    exif[0x0112] = 6
    Image.new("RGB", (6000, 4000), "red").save(src, exif=exif)
    thumbnail._thumb_photo(src, dest)
    with Image.open(dest) as im:
        assert im.height == thumbnail.THUMB_SIZE
        assert im.width == pytest.approx(thumbnail.THUMB_SIZE * 2 / 3, abs=2)
