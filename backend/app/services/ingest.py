"""End-to-end ingestion: scan -> exif -> dedup -> copy -> persist.

Call order (per card session):
  1. Scanner.scan produces a ScanResult.
  2. exif_reader.read_many enriches in batches.
  3. dedup filters out files whose partial_hash+size already exist in DB (ADR 004).
  4. Copier copies remaining files to {library}/{client_slug}/{project_slug}/{YYYY-MM-DD}/{camera_slug}/.
  5. Results persisted as IngestedFile rows.

Files are processed by group (a media file plus its sidecars share a group_key). A group is
copied all-or-nothing via copy_group, and every file in a group lands in the same destination
folder derived from the group's primary media file. This keeps a clip and its XML/THM sidecar
together even though the sidecar carries no EXIF of its own.
"""

from __future__ import annotations

import json
from collections import defaultdict
from datetime import date
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import config as config_mod
from app.core.logger import logger
from app.db.models import IngestedFile, Project, ScanSession
from app.db.session import get_session
from app.services import formats
from app.services.copier import Copier, CopyRequest
from app.services.events import bus
from app.services.exif_reader import ExifData, read_many
from app.services.hasher import partial_hash
from app.services.scanner import ScannedFile, ScanResult
from app.utils.ids import new_id

# Sidecars carry no media of their own; the primary is whichever real media file anchors a group.
_MEDIA_CATEGORIES = ("video", "raw", "photo", "audio")


class IngestOrchestrator:
    def __init__(self) -> None:
        self._copier = Copier(workers=2)

    async def ingest(
        self, scan: ScanResult, project_id: str, destination_root: Path | None = None
    ) -> dict[str, Any]:
        await bus.publish("ingest.started", {"project_id": project_id, "total_files": len(scan.files)})

        async with get_session() as s:
            project = await s.get(Project, project_id)
            if project is None:
                raise ValueError(f"Project {project_id} not found")
            client_label = await self._client_label(s, project)

            session_row = ScanSession(
                id=new_id("ses_"),
                volume_uuid=scan.volume_uuid,
                total_files=len(scan.files),
                total_bytes=scan.total_bytes,
                status="running",
            )
            s.add(session_row)
            await s.commit()

        hashes: dict[Path, str] = {}
        groups, skipped = await self._filter_duplicate_groups(scan.files, hashes)
        new_files = [f for grp in groups for f in grp]
        logger.info("Dedup: {} groups / {} new files / {} groups already ingested", len(groups), len(new_files), skipped)

        exifs = await read_many([f.path for f in new_files])

        # destination_root lets a card be offloaded straight to an external disk instead of the
        # internal default library, which matters because Mac internal storage fills up fast.
        library = destination_root if destination_root is not None else Path(config_mod.load().library_root)
        total = len(new_files)
        persisted = 0
        failed = 0
        verified: list[dict[str, str]] = []
        for grp in groups:
            primary = _primary_of(grp)
            primary_exif = exifs.get(str(primary.path), ExifData())
            _enrich_from_telemetry(primary, primary_exif, grp)
            folder = _dest_folder(library, client_label, project.name, primary, primary_exif)
            reqs = [CopyRequest(source=f.path, dest=_unique_in(folder, f.path.name)) for f in grp]
            try:
                reports = await self._copier.copy_group(reqs)
            except Exception as exc:
                logger.warning("Group copy failed (anchor {}): {}", primary.path.name, exc)
                failed += len(grp)
                continue
            for scanned, report in zip(grp, reports, strict=True):
                exif = exifs.get(str(scanned.path), ExifData())
                try:
                    async with get_session() as s:
                        s.add(
                            IngestedFile(
                                id=new_id("fil_"),
                                content_hash=report.content_hash,
                                partial_hash=hashes.get(scanned.path, ""),
                                size_bytes=report.size_bytes,
                                original_name=scanned.path.name,
                                dest_path=str(report.dest),
                                project_id=project_id,
                                source_volume_uuid=scan.volume_uuid,
                                file_category=scanned.category,
                                mime_type=exif.mime_type,
                                codec=exif.codec,
                                camera_make=exif.make,
                                camera_model=exif.model,
                                capture_date=exif.capture_date,
                                capture_tz_offset=exif.tz_offset,
                                duration_sec=exif.duration_sec,
                                width=exif.width,
                                height=exif.height,
                                bitrate=exif.bitrate,
                                gps_lat=exif.gps_lat,
                                gps_lng=exif.gps_lng,
                                exif_json=json.dumps(exif.raw, default=str) if exif.raw else None,
                            )
                        )
                        await s.commit()
                except IntegrityError as exc:
                    # A duplicate dest_path (e.g. a leftover DB row) must not abort the whole run.
                    logger.warning("Persist skipped for {}: {}", scanned.path.name, exc)
                    failed += 1
                    continue
                verified.append({"source": str(scanned.path), "content_hash": report.content_hash})
                persisted += 1
                await bus.publish(
                    "ingest.progress",
                    {"done": persisted, "total": total, "filename": scanned.path.name},
                )

        # Always close out the session row, even if the loop above raised, so it never sticks in
        # 'running' and the next boot's orphan sweep stays meaningful.
        from datetime import datetime

        async with get_session() as s:
            row = await s.get(ScanSession, session_row.id)
            if row is not None:
                row.status = "completed"
                row.ended_at = datetime.utcnow()
                await s.commit()

        await bus.publish(
            "ingest.completed",
            {"project_id": project_id, "persisted": persisted, "skipped_dupes": skipped},
        )
        try:
            from app.services.memory import record_ingestion

            await record_ingestion(project_id, persisted, scan.total_bytes)
        except Exception as exc:
            logger.warning("Memory hook failed (non-blocking): {}", exc)
        return {
            "persisted": persisted,
            "skipped_dupes": skipped,
            "failed": failed,
            "destination_root": str(library),
            "verified_sources": verified,
        }

    async def _filter_duplicate_groups(
        self, files: list[ScannedFile], hashes: dict[Path, str]
    ) -> tuple[list[list[ScannedFile]], int]:
        """Group files by group_key, dedup at the group level on the primary media file.

        hashes is populated with each kept file's partial_hash so the persistence step can reuse
        it instead of re-reading every file from the card a second time.
        """
        grouped: dict[str, list[ScannedFile]] = defaultdict(list)
        for f in files:
            grouped[f.group_key].append(f)

        keep: list[list[ScannedFile]] = []
        skipped = 0
        async with get_session() as s:
            for members in grouped.values():
                primary = _primary_of(members)
                partial, _ = await partial_hash(primary.path)
                match = (
                    await s.execute(select(IngestedFile).where(IngestedFile.partial_hash == partial).limit(1))
                ).scalar_one_or_none()
                if match is not None and match.size_bytes == primary.size_bytes:
                    skipped += 1
                    continue
                hashes[primary.path] = partial  # reuse the hash already computed for dedup
                for f in members:
                    if f.path not in hashes:
                        hashes[f.path], _ = await partial_hash(f.path)
                keep.append(members)
        return keep, skipped

    async def _client_label(self, s: AsyncSession, project: Project) -> str:
        if project.client_id is None:
            return "Sans client"
        from app.db.models import Client

        client = await s.get(Client, project.client_id)
        return client.name if client else "Client inconnu"


def _enrich_from_telemetry(primary: ScannedFile, exif: ExifData, group: list[ScannedFile]) -> None:
    """Drone MP4s rarely carry GPS; pull a point from the group's .srt so the clip is locatable."""
    if exif.gps_lat is not None or primary.category != "video":
        return
    srt = next((f for f in group if f.ext == ".srt"), None)
    if srt is None:
        return
    from app.services.telemetry import parse_srt

    tel = parse_srt(srt.path)
    if tel.gps_lat is not None and tel.gps_lng is not None:
        exif.gps_lat = tel.gps_lat
        exif.gps_lng = tel.gps_lng


def _primary_of(group: list[ScannedFile]) -> ScannedFile:
    """The media file that anchors a group. Sidecars inherit its destination folder."""
    for category in _MEDIA_CATEGORIES:
        for f in group:
            if f.category == category:
                return f
    return group[0]


def _safe_mtime_date(path: Path) -> date:
    # The card may have been ejected between scan and copy; fall back to today rather than crash.
    try:
        return date.fromtimestamp(path.stat().st_mtime)
    except OSError:
        return date.today()


def _dest_folder(library: Path, client_label: str, project_label: str, primary: ScannedFile, exif: ExifData) -> Path:
    capture = exif.capture_date.date() if exif.capture_date else _safe_mtime_date(primary.path)
    if primary.category == "other" and not exif.model:
        device = "Fichiers"
    else:
        device = formats.friendly_device(exif.make, exif.model, primary.camera_structure)
    return (
        library
        / formats.safe_component(client_label, "Sans client")
        / formats.safe_component(project_label, "Projet")
        / capture.isoformat()
        / formats.safe_component(device, "Appareil inconnu")
    )


def _unique_in(folder: Path, name: str) -> Path:
    candidate = folder / name
    if not candidate.exists():
        return candidate
    stem = candidate.stem
    suffix = candidate.suffix
    for i in range(1, 1000):
        alt = folder / f"{stem}_{i:03d}{suffix}"
        if not alt.exists():
            return alt
    raise RuntimeError(f"Too many naming collisions under {folder}")
