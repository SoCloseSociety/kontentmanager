"""ASC MHL v2 manifest and CSV listing of a project.

ASC MHL (https://github.com/ascmitc/mhl) is the open standard film crews use to hand over media with
its checksums. Any compatible tool can then verify the folder without KontentManager.

A history is a chain of generations. Each export only adds the files no earlier generation lists, and
never rewrites one: the chain file pins every generation with a C4 hash.
"""

from __future__ import annotations

import csv
import hashlib
import io
import os
import platform
import xml.etree.ElementTree as ET
from collections import defaultdict
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from sqlalchemy import select

from app import __version__
from app.core.errors import ConflictError, ProjectNotFoundError
from app.db.models import FileCopy, IngestedFile, Project
from app.db.session import get_session
from app.services.integrity import is_offline

NS = "urn:ASC:MHL:v2.0"
CHAIN_NS = "urn:ASC:MHL:DIRECTORY:v2.0"
_B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"
_IGNORED = (".DS_Store", "ascmhl", "ascmhl/")


def c4_id(data: bytes) -> str:
    """SMPTE ST 2114: SHA-512 in base 58, left-padded to 88 characters, prefixed with c4."""
    n = int.from_bytes(hashlib.sha512(data).digest(), "big")
    out = ""
    while n:
        n, rem = divmod(n, 58)
        out = _B58[rem] + out
    return "c4" + out.rjust(88, "1")


async def export_project(project_id: str) -> dict[str, Any]:
    async with get_session() as s:
        project = await s.get(Project, project_id)
        if project is None:
            raise ProjectNotFoundError("projet introuvable")
        rows = (
            await s.execute(
                select(IngestedFile).where(IngestedFile.project_id == project_id).order_by(IngestedFile.dest_path)
            )
        ).scalars().all()
        copies: dict[str, list[str]] = defaultdict(list)
        for file_id, path in (
            await s.execute(
                select(FileCopy.file_id, FileCopy.path)
                .join(IngestedFile, FileCopy.file_id == IngestedFile.id)
                .where(IngestedFile.project_id == project_id, FileCopy.healthy == 1)
            )
        ).all():
            copies[file_id].append(path)
    if not rows:
        raise ConflictError("ce projet ne contient aucun fichier")

    # Layout is root/client/project/date/device/name: one history per project folder, since a project
    # may be spread over several disks.
    roots: dict[Path, list[IngestedFile]] = defaultdict(list)
    for row in rows:
        roots[Path(row.dest_path).parents[2]].append(row)

    written: list[str] = []
    added = 0
    offline = 0
    absent = 0
    for root, files in roots.items():
        if not root.is_dir():
            offline += len(files)
            continue
        # A manifest vouches for what is in the folder: listing a vanished file would be a lie.
        present = [f for f in files if Path(f.dest_path).is_file()]
        absent += len(files) - len(present)
        added += _add_generation(root, present)
        report = root / "ascmhl" / f"releve_{datetime.now():%Y-%m-%d}.csv"
        report.parent.mkdir(exist_ok=True)
        _write_atomic(report, _csv(present, copies))
        written.append(str(root))
    if not written:
        raise ConflictError("le disque de ce projet n'est pas branché" if all(is_offline(r) for r in roots) else "dossier du projet introuvable")
    return {"folders": written, "added": added, "offline": offline, "missing": absent}


def _add_generation(root: Path, files: list[IngestedFile]) -> int:
    folder = root / "ascmhl"
    listed, last = _read_history(folder)
    fresh = [f for f in files if Path(f.dest_path).relative_to(root).as_posix() not in listed]
    if not fresh:
        return 0
    folder.mkdir(exist_ok=True)
    now = datetime.now(UTC)
    number = last + 1
    name = f"{number:04d}_{root.name}_{now:%Y-%m-%d_%H%M%S}Z.mhl"
    data = _hashlist(root, fresh, now)
    _write_atomic(folder / name, data)
    _append_to_chain(folder / "ascmhl_chain.xml", number, name, c4_id(data))
    return len(fresh)


def _read_history(folder: Path) -> tuple[set[str], int]:
    listed: set[str] = set()
    last = 0
    for path in folder.glob("*.mhl"):
        prefix = path.name.split("_", 1)[0]
        if prefix.isdigit():
            last = max(last, int(prefix))
        try:
            tree = ET.parse(path)
        except ET.ParseError as exc:
            raise ConflictError(f"manifeste existant illisible : {path.name}") from exc
        listed.update(e.text or "" for e in tree.iterfind(f".//{{{NS}}}hash/{{{NS}}}path"))
    return listed, last


def _iso(moment: datetime) -> str:
    # The database stores naive UTC; the standard wants an explicit offset.
    return (moment if moment.tzinfo else moment.replace(tzinfo=UTC)).isoformat(timespec="seconds")


def _hashlist(root: Path, files: list[IngestedFile], now: datetime) -> bytes:
    ET.register_namespace("", NS)

    def sub(parent: ET.Element, tag: str, text: str | None = None, **attrs: str) -> ET.Element:
        el = ET.SubElement(parent, f"{{{NS}}}{tag}", attrs)
        el.text = text
        return el

    doc = ET.Element(f"{{{NS}}}hashlist", {"version": "2.0"})
    creator = sub(doc, "creatorinfo")
    sub(creator, "creationdate", _iso(now))
    # Not the real host name: it often carries the owner's name, and this file is meant to be shared.
    sub(creator, "hostname", platform.system() or "macOS")
    sub(creator, "tool", "KontentManager", version=__version__)
    process = sub(doc, "processinfo")
    sub(process, "process", "transfer")
    ignore = sub(process, "ignore")
    for pattern in _IGNORED:
        sub(ignore, "pattern", pattern)
    hashes = sub(doc, "hashes")
    for f in files:
        path = Path(f.dest_path)
        modified = datetime.fromtimestamp(path.stat().st_mtime, UTC)
        entry = sub(hashes, "hash")
        sub(entry, "path", path.relative_to(root).as_posix(), size=str(f.size_bytes), lastmodificationdate=_iso(modified))
        # Dated from the import: that is when the bytes were read and verified, not now.
        sub(entry, "xxh128", f.content_hash, action="original", hashdate=_iso(f.ingested_at))
    return _serialise(doc)


def _append_to_chain(path: Path, number: int, name: str, digest: str) -> None:
    ET.register_namespace("", CHAIN_NS)
    if path.exists():
        try:
            doc = ET.parse(path).getroot()
        except ET.ParseError as exc:
            raise ConflictError("chaîne de manifestes existante illisible") from exc
    else:
        doc = ET.Element(f"{{{CHAIN_NS}}}ascmhldirectory")
    entry = ET.SubElement(doc, f"{{{CHAIN_NS}}}hashlist", {"sequencenr": str(number)})
    ET.SubElement(entry, f"{{{CHAIN_NS}}}path").text = name
    ET.SubElement(entry, f"{{{CHAIN_NS}}}c4").text = digest
    _write_atomic(path, _serialise(doc))


def _serialise(doc: ET.Element) -> bytes:
    ET.indent(doc)
    body: str = ET.tostring(doc, encoding="unicode")
    return f'<?xml version="1.0" encoding="UTF-8"?>\n{body}\n'.encode()


def _csv(files: list[IngestedFile], copies: dict[str, list[str]]) -> bytes:
    out = io.StringIO()
    writer = csv.writer(out, delimiter=";")
    writer.writerow(["Fichier", "Type", "Octets", "Prise de vue", "Appareil", "xxh128", "Importé le (UTC)", "Emplacement", "Deuxième copie"])
    for f in files:
        writer.writerow(
            _plain(v)
            for v in (
                f.original_name,
                f.file_category or "",
                f.size_bytes,
                f.capture_date or "",
                " ".join(x for x in (f.camera_make, f.camera_model) if x),
                f.content_hash,
                f.ingested_at.replace(microsecond=0),
                f.dest_path,
                " | ".join(copies.get(f.id, [])),
            )
        )
    # BOM: without it Excel reads the accents as Latin-1.
    return b"\xef\xbb\xbf" + out.getvalue().encode("utf-8")


def _plain(value: object) -> str:
    """A file name on a card is untrusted input: neutralise what a spreadsheet would run as a formula."""
    text = str(value)
    return f"'{text}" if text[:1] in ("=", "+", "-", "@") else text


def _write_atomic(path: Path, data: bytes) -> None:
    tmp = path.with_name(path.name + ".kmtmp")
    try:
        tmp.write_bytes(data)
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)
