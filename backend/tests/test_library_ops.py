"""Manual triage reassignment: files must physically move and the DB stay consistent."""

from __future__ import annotations

from pathlib import Path

import pytest
from app.db.models import IngestedFile, Project
from app.db.session import get_session, init_db
from app.services.library_ops import reassign_files


async def _make_file(root: Path, client: str, project: str, name: str, project_id: str) -> str:
    folder = root / client / project / "2025-11-03" / "Sony ZV-E10M2"
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / name
    path.write_bytes(b"x" * 32)
    fid = f"fil_{name}"
    async with get_session() as s:
        s.add(
            IngestedFile(
                id=fid,
                content_hash=name,
                partial_hash=f"{name}:32",
                size_bytes=32,
                original_name=name,
                dest_path=str(path),
                project_id=project_id,
                file_category="photo",
            )
        )
        await s.commit()
    return fid


@pytest.mark.asyncio
async def test_reassign_moves_file_and_updates_db(tmp_path: Path) -> None:
    await init_db()
    async with get_session() as s:
        s.add(Project(id="prj_src", name="Source", slug="source"))
        s.add(Project(id="prj_dst", name="Dest", slug="dest"))
        await s.commit()

    root = tmp_path / "lib"
    fid = await _make_file(root, "Sans client", "Source", "DSC1.JPG", "prj_src")
    old_path = root / "Sans client" / "Source" / "2025-11-03" / "Sony ZV-E10M2" / "DSC1.JPG"

    result = await reassign_files([fid], "prj_dst")
    assert result == {"moved": 1, "skipped": 0, "failed": 0}

    new_path = root / "Sans client" / "Dest" / "2025-11-03" / "Sony ZV-E10M2" / "DSC1.JPG"
    assert new_path.exists()
    assert not old_path.exists()
    async with get_session() as s:
        row = await s.get(IngestedFile, fid)
        assert row is not None
        assert row.project_id == "prj_dst"
        assert row.dest_path == str(new_path)


@pytest.mark.asyncio
async def test_reassign_commits_valid_files_alongside_a_missing_id(tmp_path: Path) -> None:
    """A bad entry in the batch (unknown id) must not prevent valid files being moved and committed."""
    await init_db()
    async with get_session() as s:
        s.add(Project(id="prj_src", name="Source", slug="source"))
        s.add(Project(id="prj_dst", name="Dest", slug="dest"))
        await s.commit()

    root = tmp_path / "lib"
    a = await _make_file(root, "Sans client", "Source", "A.JPG", "prj_src")
    b = await _make_file(root, "Sans client", "Source", "B.JPG", "prj_src")

    result = await reassign_files([a, "fil_does_not_exist", b], "prj_dst")
    assert result == {"moved": 2, "skipped": 1, "failed": 0}
    async with get_session() as s:
        for fid in (a, b):
            row = await s.get(IngestedFile, fid)
            assert row is not None and row.project_id == "prj_dst"  # both committed
            assert Path(row.dest_path).exists()


@pytest.mark.asyncio
async def test_reassign_to_same_project_is_skipped(tmp_path: Path) -> None:
    await init_db()
    async with get_session() as s:
        s.add(Project(id="prj_only", name="Only", slug="only"))
        await s.commit()
    root = tmp_path / "lib"
    fid = await _make_file(root, "Sans client", "Only", "DSC2.JPG", "prj_only")
    result = await reassign_files([fid], "prj_only")
    assert result["skipped"] == 1 and result["moved"] == 0


async def _two_projects() -> None:
    await init_db()
    async with get_session() as s:
        s.add(Project(id="prj_src", name="Source", slug="source"))
        s.add(Project(id="prj_dst", name="Dest", slug="dest"))
        await s.commit()


async def test_reassign_missing_file_fails_and_keeps_the_row(tmp_path: Path) -> None:
    await _two_projects()
    root = tmp_path / "lib"
    gone = await _make_file(root, "Sans client", "Source", "GONE.JPG", "prj_src")
    fine = await _make_file(root, "Sans client", "Source", "OK.JPG", "prj_src")
    next(root.rglob("GONE.JPG")).unlink()
    assert await reassign_files([gone, fine], "prj_dst") == {"moved": 1, "skipped": 0, "failed": 1}
    async with get_session() as s:
        row = await s.get(IngestedFile, gone)
        assert row is not None and row.project_id == "prj_src" and "Source" in row.dest_path


async def test_reassign_takes_sidecars_along(tmp_path: Path) -> None:
    await _two_projects()
    root = tmp_path / "lib"
    clip = await _make_file(root, "Sans client", "Source", "C0002.MP4", "prj_src")
    side = await _make_file(root, "Sans client", "Source", "C0002M01.XML", "prj_src")
    other = await _make_file(root, "Sans client", "Source", "C0003M01.XML", "prj_src")
    async with get_session() as s:
        for fid in (side, other):
            row = await s.get(IngestedFile, fid)
            assert row is not None
            row.file_category = "sidecar"
        await s.commit()
    assert await reassign_files([clip, side], "prj_dst") == {"moved": 2, "skipped": 0, "failed": 0}
    names = {p.name for p in (root / "Sans client" / "Dest").rglob("*") if p.is_file()}
    assert names == {"C0002.MP4", "C0002M01.XML"}


async def test_reassign_undoes_the_move_when_the_database_refuses(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from sqlalchemy.exc import OperationalError
    from sqlalchemy.ext.asyncio import AsyncSession

    await _two_projects()
    root = tmp_path / "lib"
    fid = await _make_file(root, "Sans client", "Source", "A.JPG", "prj_src")

    async def locked(self: AsyncSession) -> None:
        raise OperationalError("commit", {}, Exception("database is locked"))

    monkeypatch.setattr(AsyncSession, "commit", locked)
    assert (await reassign_files([fid], "prj_dst"))["failed"] == 1
    assert (root / "Sans client" / "Source" / "2025-11-03" / "Sony ZV-E10M2" / "A.JPG").exists()
