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
