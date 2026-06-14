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

import asyncio
import json
import os
import shutil
from collections import defaultdict
from datetime import date
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import config as config_mod
from app.core.errors import DiskFullError, ImportInProgressError, ProjectNotFoundError
from app.core.logger import logger
from app.db.models import IngestedFile, Project, ScanSession
from app.db.session import get_session
from app.services import formats
from app.services.copier import DISK_MARGIN, Copier, CopyReport, CopyRequest
from app.services.events import bus
from app.services.exif_reader import ExifData, read_many
from app.services.hasher import full_hash, partial_hash
from app.services.scanner import ScannedFile, ScanResult
from app.utils.ids import new_id

# Sidecars carry no media of their own; the primary is whichever real media file anchors a group.
_MEDIA_CATEGORIES = ("video", "raw", "photo", "audio")

# Cooperative cancellation, keyed by the card being imported (one import per card at a time). The
# flag is checked at group boundaries so a stopped import never leaves a half-copied group: each
# group stays all-or-nothing, and everything already imported is kept and tracked.
_cancellations: dict[str, asyncio.Event] = {}


def request_cancel(volume_uuid: str) -> bool:
    """Signal an in-flight import for this card to stop at the next group boundary."""
    event = _cancellations.get(volume_uuid)
    if event is None:
        return False
    event.set()
    return True


class IngestOrchestrator:
    def __init__(self) -> None:
        self._copier = Copier(workers=2)

    async def ingest(
        self, scan: ScanResult, project_id: str, destination_root: Path | None = None
    ) -> dict[str, Any]:
        # Claim the card atomically: there is no await between the membership check and the insert, so
        # under asyncio two concurrent imports of the same card cannot both pass. The second is
        # rejected rather than silently clobbering the first's cancel handle / session.
        if scan.volume_uuid in _cancellations:
            raise ImportInProgressError("un import est deja en cours pour ce support")
        cancel_event = asyncio.Event()
        _cancellations[scan.volume_uuid] = cancel_event

        session_row: ScanSession | None = None
        persisted = 0
        failed = 0
        skipped = 0
        verified: list[dict[str, str]] = []
        status = "failed"
        cancelled = False
        try:
            await bus.publish("ingest.started", {"project_id": project_id, "total_files": len(scan.files)})

            async with get_session() as s:
                project = await s.get(Project, project_id)
                if project is None:
                    raise ProjectNotFoundError(f"Project {project_id} not found")
                client_label = await self._client_label(s, project)
                project_name = project.name  # read while attached; reused after the session closes

                session_row = ScanSession(
                    id=new_id("ses_"),
                    volume_uuid=scan.volume_uuid,
                    total_files=len(scan.files),
                    total_bytes=scan.total_bytes,
                    status="running",
                )
                s.add(session_row)
                await s.commit()

            # destination_root lets a card be offloaded straight to an external disk instead of the
            # internal default library, which matters because Mac internal storage fills up fast.
            library = destination_root if destination_root is not None else Path(config_mod.load().library_root)

            hashes: dict[Path, str] = {}
            groups, skipped = await self._filter_duplicate_groups(scan.files, hashes)
            new_files = [f for grp in groups for f in grp]
            logger.info(
                "Dedup: {} groups / {} new files / {} groups already ingested", len(groups), len(new_files), skipped
            )

            # Check the whole run fits before copying a single byte: a per-group check lets the first
            # groups land and then fails mid-card, leaving a half-imported support behind.
            self._check_total_space(new_files, library)

            exifs = await read_many([f.path for f in new_files])
            total = len(new_files)
            for grp in groups:
                if cancel_event.is_set():
                    # Stop at a group boundary so no group is left half-copied; what is already
                    # imported stays imported and tracked.
                    cancelled = True
                    break
                primary = _primary_of(grp)
                primary_exif = exifs.get(str(primary.path), ExifData())
                _enrich_from_telemetry(primary, primary_exif, grp)
                folder = _dest_folder(library, client_label, project_name, primary, primary_exif)
                reqs = [CopyRequest(source=f.path, dest=_unique_in(folder, f.path.name)) for f in grp]
                try:
                    reports = await self._copier.copy_group(reqs)
                except Exception as exc:
                    logger.warning("Group copy failed (anchor {}): {}", primary.path.name, exc)
                    failed += len(grp)
                    await bus.publish("ingest.error", {"filename": primary.path.name, "error": str(exc)})
                    continue
                for scanned, report in zip(grp, reports, strict=True):
                    exif = exifs.get(str(scanned.path), ExifData())
                    outcome = await self._persist(
                        scanned, report, hashes.get(scanned.path, ""), exif, project_id, scan.volume_uuid
                    )
                    if outcome == "persisted":
                        verified.append({"source": str(scanned.path), "content_hash": report.content_hash})
                        persisted += 1
                        await bus.publish(
                            "ingest.progress",
                            {"done": persisted, "total": total, "filename": scanned.path.name},
                        )
                    elif outcome == "duplicate":
                        skipped += 1
                    else:
                        failed += 1
            status = "cancelled" if cancelled else "completed"
        except Exception as exc:
            await bus.publish("ingest.error", {"project_id": project_id, "error": str(exc)})
            raise
        finally:
            _cancellations.pop(scan.volume_uuid, None)
            # Always move the session out of 'running', even if the body raised, so it never sticks
            # and the next boot's orphan sweep stays meaningful. session_row is None only if we failed
            # before creating it (e.g. unknown project) -- nothing to close out then.
            if session_row is not None:
                from datetime import datetime

                async with get_session() as s:
                    row = await s.get(ScanSession, session_row.id)
                    if row is not None:
                        row.status = status
                        row.ended_at = datetime.utcnow()
                        await s.commit()

        await bus.publish(
            "ingest.completed",
            {
                "project_id": project_id,
                "persisted": persisted,
                "skipped_dupes": skipped,
                "failed": failed,
                "cancelled": cancelled,
            },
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
            "cancelled": cancelled,
            "destination_root": str(library),
            "verified_sources": verified,
        }

    async def _persist(
        self,
        scanned: ScannedFile,
        report: CopyReport,
        partial: str,
        exif: ExifData,
        project_id: str,
        volume_uuid: str,
    ) -> str:
        """Persist one copied file. Returns 'persisted' | 'duplicate' | 'failed'.

        Reconciles filesystem-uniqueness with DB-uniqueness so a constraint violation never leaves an
        untracked orphan on disk and never deletes a genuinely distinct file:
        - dest_path collision (a stale row owns this exact path) -> rename the copy and retry once.
        - content collision (the dedup unique index) -> the copy is redundant, unlink it and skip.
        """

        def make(dest_path: str) -> IngestedFile:
            return IngestedFile(
                id=new_id("fil_"),
                content_hash=report.content_hash,
                partial_hash=partial,
                size_bytes=report.size_bytes,
                original_name=scanned.path.name,
                dest_path=dest_path,
                project_id=project_id,
                source_volume_uuid=volume_uuid,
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

        dest = report.dest
        for attempt in range(2):
            try:
                async with get_session() as s:
                    s.add(make(str(dest)))
                    await s.commit()
                return "persisted"
            except IntegrityError as exc:
                msg = str(getattr(exc, "orig", exc))
                if "dest_path" in msg and attempt == 0:
                    alt = _unique_in(dest.parent, dest.name)
                    try:
                        os.replace(dest, alt)
                        dest = alt
                        continue
                    except OSError:
                        pass
                _safe_unlink(dest)
                if "content_hash" in msg or "uq_files_content" in msg:
                    logger.info("Persist dedup for {}: identical content already in library", scanned.path.name)
                    return "duplicate"
                logger.warning("Persist failed for {}: {}", scanned.path.name, exc)
                return "failed"
        _safe_unlink(dest)
        return "failed"

    def _check_total_space(self, files: list[ScannedFile], library: Path) -> None:
        if not files:
            return
        total = sum(f.size_bytes for f in files)
        library.mkdir(parents=True, exist_ok=True)
        free = shutil.disk_usage(library).free
        if free < total * DISK_MARGIN:
            raise DiskFullError(
                f"need {int(total * DISK_MARGIN)} bytes for {len(files)} files, only {free} free"
            )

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
                # Two-tier dedup (ADR 004): a partial-hash hit (first 1 MB + size) is only a candidate.
                # Distinct files can share a header and size (RAW bursts, same-camera clips), so confirm
                # with the full content hash before skipping; otherwise we would silently drop new data.
                candidates = (
                    await s.execute(
                        select(IngestedFile.content_hash).where(IngestedFile.partial_hash == partial)
                    )
                ).scalars().all()
                if candidates:
                    full = await full_hash(primary.path)
                    if full in set(candidates):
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


def _safe_unlink(p: Path) -> None:
    try:
        p.unlink(missing_ok=True)
    except OSError:
        pass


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
