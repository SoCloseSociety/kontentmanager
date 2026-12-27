"""Ingest orchestrator: two-tier dedup, idempotency, no orphan left on disk.

The headline regression: two distinct files that share their first 1 MB and their size collide on the
partial hash. The orchestrator must NOT drop the second one as a duplicate (silent data loss); only a
full-content-hash match is a real duplicate.
"""

from __future__ import annotations

from datetime import datetime
from pathlib import Path

import pytest
from app.db.models import IngestedFile, Project
from app.db.session import get_session, init_db
from app.services import formats
from app.services.ingest import IngestOrchestrator
from app.services.scanner import ScannedFile, ScanResult
from app.utils.ids import new_id
from sqlalchemy import func, select

PARTIAL = 1024 * 1024  # hasher.PARTIAL_BYTES: only the first 1 MB feeds the partial hash


def _scanned(path: Path, root: Path, category: str = "photo") -> ScannedFile:
    st = path.stat()
    rel = str(path.relative_to(root))
    return ScannedFile(
        path=path,
        relative_path=rel,
        size_bytes=st.st_size,
        mtime=datetime.fromtimestamp(st.st_mtime),
        ext=path.suffix.lower(),
        category=category,
        camera_structure=None,
        group_key=formats.sidecar_group_key(Path(rel)),
    )


def _scan(root: Path, files: list[Path]) -> ScanResult:
    scanned = [_scanned(f, root) for f in files]
    return ScanResult(
        volume_uuid="VOL-TEST",
        root=root,
        files=scanned,
        total_bytes=sum(s.size_bytes for s in scanned),
    )


async def _make_project() -> str:
    pid = new_id("prj_")
    async with get_session() as s:
        s.add(Project(id=pid, name="Demo", slug=f"demo-{pid[-6:]}"))
        await s.commit()
    return pid


async def _file_count() -> int:
    async with get_session() as s:
        return int((await s.execute(select(func.count()).select_from(IngestedFile))).scalar_one())


@pytest.mark.asyncio
async def test_partial_collision_distinct_content_both_imported(tmp_path: Path) -> None:
    """Same first 1 MB + same size but different tails: BOTH must be imported, not deduped."""
    await init_db()
    pid = await _make_project()
    card = tmp_path / "card"
    card.mkdir()
    a = card / "IMG_0001.jpg"
    b = card / "IMG_0002.jpg"
    a.write_bytes(b"A" * PARTIAL + b"X" * 100)  # identical head + size, distinct tail
    b.write_bytes(b"A" * PARTIAL + b"Y" * 100)

    lib = tmp_path / "lib"
    res = await IngestOrchestrator().ingest(_scan(card, [a, b]), pid, destination_root=lib)

    assert res["persisted"] == 2, "distinct files sharing a header must not be deduped away"
    assert res["skipped_dupes"] == 0
    assert res["failed"] == 0
    assert len(list(lib.rglob("*.jpg"))) == 2
    assert list(lib.rglob("*.kmtmp")) == []  # no orphan temp left behind
    assert await _file_count() == 2


@pytest.mark.asyncio
async def test_reimport_same_card_is_idempotent(tmp_path: Path) -> None:
    """A true duplicate (identical content) is skipped on a second run; nothing copied twice."""
    await init_db()
    pid = await _make_project()
    card = tmp_path / "card"
    card.mkdir()
    a = card / "A.jpg"
    b = card / "B.jpg"
    a.write_bytes(b"A" * PARTIAL + b"X" * 100)
    b.write_bytes(b"A" * PARTIAL + b"Y" * 100)
    lib = tmp_path / "lib"

    first = await IngestOrchestrator().ingest(_scan(card, [a, b]), pid, destination_root=lib)
    assert first["persisted"] == 2

    second = await IngestOrchestrator().ingest(_scan(card, [a, b]), pid, destination_root=lib)
    assert second["persisted"] == 0
    assert second["skipped_dupes"] == 2
    assert len(list(lib.rglob("*.jpg"))) == 2  # still two, not four
    assert await _file_count() == 2


@pytest.mark.asyncio
async def test_cancel_stops_at_group_boundary(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """A cancel during import stops cleanly between groups: imported files stay, the rest are skipped."""
    from app.services import ingest as ingest_mod

    await init_db()
    pid = await _make_project()
    card = tmp_path / "card"
    card.mkdir()
    files = []
    for i in range(4):
        f = card / f"IMG_{i}.jpg"
        f.write_bytes(bytes([i]) * 4096)  # distinct content -> 4 independent groups, no dedup
        files.append(f)
    scan = _scan(card, files)

    orig = ingest_mod.Copier.copy_group
    calls = {"n": 0}

    async def patched(self: object, group: list) -> list:  # type: ignore[type-arg]
        calls["n"] += 1
        result = await orig(self, group)  # type: ignore[arg-type]
        if calls["n"] == 1:
            ingest_mod.request_cancel(scan.volume_uuid)  # cancel right after the first group lands
        return result

    monkeypatch.setattr(ingest_mod.Copier, "copy_group", patched)

    res = await IngestOrchestrator().ingest(scan, pid, destination_root=tmp_path / "lib")
    assert res["cancelled"] is True
    assert res["persisted"] == 1  # only the first group was imported before the stop
    assert await _file_count() == 1
    # The registry is cleaned up so a later import is not pre-cancelled.
    assert ingest_mod.request_cancel(scan.volume_uuid) is False


@pytest.mark.asyncio
async def test_missing_project_raises_typed_error(tmp_path: Path) -> None:
    from app.core.errors import ProjectNotFoundError

    await init_db()
    card = tmp_path / "card"
    card.mkdir()
    f = card / "A.jpg"
    f.write_bytes(b"A" * 2048)
    with pytest.raises(ProjectNotFoundError):
        await IngestOrchestrator().ingest(_scan(card, [f]), "prj_does_not_exist")


@pytest.mark.asyncio
async def test_concurrent_import_same_card_rejected(tmp_path: Path) -> None:
    """A second import of a card already importing is rejected, not allowed to clobber the first."""
    import asyncio

    from app.core.errors import ImportInProgressError
    from app.services import ingest as ingest_mod

    await init_db()
    pid = await _make_project()
    card = tmp_path / "card"
    card.mkdir()
    f = card / "A.jpg"
    f.write_bytes(b"A" * 2048)
    scan = _scan(card, [f])

    ingest_mod._cancellations[scan.volume_uuid] = asyncio.Event()  # simulate an in-flight import
    try:
        with pytest.raises(ImportInProgressError):
            await IngestOrchestrator().ingest(scan, pid, destination_root=tmp_path / "lib")
    finally:
        ingest_mod._cancellations.pop(scan.volume_uuid, None)


async def _rows() -> list[IngestedFile]:
    async with get_session() as s:
        return list((await s.execute(select(IngestedFile))).scalars().all())


async def _run(files: list[Path], root: Path, pid: str, lib: Path, volume: str = "VOL-TEST") -> dict:  # type: ignore[type-arg]
    scan = ScanResult(volume_uuid=volume, root=root)
    scan.files = [_scanned(f, root, formats.categorize(f.suffix) or "other") for f in files]
    scan.total_bytes = sum(f.size_bytes for f in scan.files)
    return await IngestOrchestrator().ingest(scan, pid, destination_root=lib)


async def test_new_sibling_of_an_imported_file_is_not_skipped(tmp_path: Path) -> None:
    """RAW imported alone, then the whole card: the JPEG of the same shot must still be copied."""
    await init_db()
    pid = await _make_project()
    card = tmp_path / "card"
    card.mkdir()
    raw, jpg = card / "IMG_1.CR3", card / "IMG_1.JPG"
    raw.write_bytes(b"raw" * 500)
    jpg.write_bytes(b"jpg" * 500)
    lib = tmp_path / "lib"
    await _run([raw], card, pid, lib)
    res = await _run([raw, jpg], card, pid, lib)
    assert (res["persisted"], res["skipped_dupes"], res["failed"]) == (1, 1, 0)
    assert len(list(lib.rglob("IMG_1.JPG"))) == 1


async def test_vanished_library_file_can_be_imported_again(tmp_path: Path) -> None:
    await init_db()
    pid = await _make_project()
    card = tmp_path / "card"
    card.mkdir()
    f = card / "A.jpg"
    f.write_bytes(b"A" * 5000)
    lib = tmp_path / "lib"
    await _run([f], card, pid, lib)
    [copy] = lib.rglob("A.jpg")
    copy.unlink()
    for target in (lib, tmp_path / "lib2"):  # same place, then somewhere else
        res = await _run([f], card, pid, target)
        assert res["persisted"] == 1
        [row] = await _rows()
        assert Path(row.dest_path).read_bytes() == f.read_bytes()
        Path(row.dest_path).unlink()


async def test_parallel_cards_with_same_names_never_overwrite(tmp_path: Path) -> None:
    """Two cards from the same camera, same clip names, same folder, imported at the same time."""
    import asyncio
    import os

    await init_db()
    pid = await _make_project()
    lib = tmp_path / "lib"
    jobs = []
    for c in ("a", "b"):
        card = tmp_path / c
        card.mkdir()
        files = []
        for i in range(8):
            for ext in ("mp4", "srt"):
                f = card / f"DJI_{i}.{ext}"
                f.write_bytes(f"{c}{i}{ext}".encode() * 4000)
                os.utime(f, (1_700_000_000, 1_700_000_000))
                files.append(f)
        jobs.append(_run(files, card, pid, lib, volume=f"VOL-{c}"))
    results = await asyncio.gather(*jobs)
    assert [r["persisted"] for r in results] == [16, 16]
    contents = {p.read_bytes() for p in lib.rglob("*") if p.is_file()}
    assert len(contents) == 32
    for row in await _rows():
        p = Path(row.dest_path)
        head = p.read_bytes()[:2].decode()
        assert p.stat().st_mtime == 1_700_000_000  # the shooting date survives the copy
        # Clip and telemetry keep a matching name even when renamed for a collision.
        twin = p.with_suffix(".srt" if p.suffix == ".mp4" else ".mp4")
        assert twin.read_bytes()[:2].decode() == head


async def test_card_pulled_mid_import_stops_with_reason(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import shutil

    from app.services import ingest as ingest_mod

    await init_db()
    pid = await _make_project()
    card = tmp_path / "card"
    card.mkdir()
    files = []
    for i in range(5):
        f = card / f"IMG_{i}.jpg"
        f.write_bytes(bytes([i]) * 4096)
        files.append(f)
    orig = ingest_mod.Copier.copy_group

    async def patched(self: object, group: list) -> list:  # type: ignore[type-arg]
        result = await orig(self, group)  # type: ignore[arg-type]
        shutil.rmtree(card, ignore_errors=True)
        return result

    monkeypatch.setattr(ingest_mod.Copier, "copy_group", patched)
    res = await _run(files, card, pid, tmp_path / "lib")
    assert res["stopped_reason"] == "card_ejected"
    assert (res["persisted"], res["failed"]) == (1, 4)
    assert not list((tmp_path / "lib").rglob("*.kmtmp"))


async def test_deleted_project_is_refused(tmp_path: Path) -> None:
    from app.core.errors import ProjectNotFoundError
    from app.services.project_manager import ProjectManager

    await init_db()
    pid = await _make_project()
    await ProjectManager().soft_delete(pid)
    card = tmp_path / "card"
    card.mkdir()
    f = card / "A.jpg"
    f.write_bytes(b"A" * 2048)
    with pytest.raises(ProjectNotFoundError):
        await _run([f], card, pid, tmp_path / "lib")
