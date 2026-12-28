"""End-to-end ingestion: scan -> exif -> dedup -> copy -> persist.

Call order (per card session):
  1. Scanner.scan produces a ScanResult.
  2. exif_reader.read_many enriches in batches.
  3. dedup drops, file by file, media whose full content is already in the library (ADR 004).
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
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import config as config_mod
from app.core.errors import (
    DestinationUnavailableError,
    DiskFullError,
    ImportInProgressError,
    ProjectNotFoundError,
)
from app.core.logger import logger
from app.db.models import IngestedFile, Project, ScanSession
from app.db.session import get_session
from app.services import formats
from app.services.copier import DISK_MARGIN, Copier, CopyReport, CopyRequest
from app.services.events import bus
from app.services.exif_reader import ExifData, read_many
from app.services.hasher import full_hash, partial_hash
from app.services.scanner import ScannedFile, ScanResult
from app.utils import fsnames
from app.utils.clock import utcnow
from app.utils.ids import new_id

# Sidecars carry no media of their own; the primary is whichever real media file anchors a group.
_MEDIA_CATEGORIES = ("video", "raw", "photo", "audio")

# Cooperative cancellation, keyed by the card being imported (one import per card at a time). The
# flag is checked at group boundaries so a stopped import never leaves a half-copied group: each
# group stays all-or-nothing, and everything already imported is kept and tracked.
_cancellations: dict[str, asyncio.Event] = {}

# Destination root of each running import, keyed like _cancellations. Lets the eject endpoint refuse
# to pull a disk that is being written to, not only the card being read.
_active_destinations: dict[str, Path] = {}


@dataclass(slots=True)
class Progress:
    done: int = 0
    total: int = 0
    bytes_done: int = 0
    bytes_total: int = 0
    filename: str = ""


ProgressCallback = Callable[[Progress], None]


@dataclass(slots=True)
class _Group:
    """Files that must land together. `primary` names the folder even when it is itself a duplicate."""

    primary: ScannedFile
    members: list[ScannedFile]


def is_volume_busy(volume_uuid: str, mount_point: Path | None = None) -> bool:
    """True while an import reads from this volume or writes to it."""
    if volume_uuid in _cancellations:
        return True
    if mount_point is None:
        return False
    return any(mount_point == d or mount_point in d.parents for d in _active_destinations.values())


def cancel_all() -> None:
    for event in _cancellations.values():
        event.set()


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
        self,
        scan: ScanResult,
        project_id: str,
        destination_root: Path | None = None,
        on_progress: ProgressCallback | None = None,
    ) -> dict[str, Any]:
        # Claim the card atomically: there is no await between the membership check and the insert, so
        # under asyncio two concurrent imports of the same card cannot both pass. The second is
        # rejected rather than silently clobbering the first's cancel handle / session.
        if scan.volume_uuid in _cancellations:
            raise ImportInProgressError("un import est déjà en cours pour ce support")
        cancel_event = asyncio.Event()
        _cancellations[scan.volume_uuid] = cancel_event

        session_row: ScanSession | None = None
        persisted = 0
        failed = 0
        skipped = 0
        verified: list[dict[str, str]] = []
        status = "failed"
        cancelled = False
        # Why the loop stopped early on its own: card_ejected | destination_lost | disk_full.
        stopped_reason: str | None = None
        progress = Progress()

        def report_progress(filename: str) -> None:
            progress.filename = filename
            if on_progress is not None:
                on_progress(progress)

        def on_bytes(n: int) -> None:
            progress.bytes_done += n
            report_progress(progress.filename)

        self._copier.on_bytes = on_bytes
        try:
            await bus.publish("ingest.started", {"project_id": project_id, "total_files": len(scan.files)})

            async with get_session() as s:
                project = await s.get(Project, project_id)
                if project is None or project.deleted_at is not None:
                    raise ProjectNotFoundError("projet introuvable")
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

            _active_destinations[scan.volume_uuid] = library
            hashes: dict[Path, str] = {}
            groups, skipped = await self._filter_duplicate_groups(scan.files, hashes)
            new_files = [f for grp in groups for f in grp.members]
            logger.info(
                "Dedup: {} groups / {} new files / {} files already ingested", len(groups), len(new_files), skipped
            )

            # Check the whole run fits before copying a single byte: a per-group check lets the first
            # groups land and then fails mid-card, leaving a half-imported support behind.
            self._check_total_space(new_files, library)

            exifs = await read_many(list({f.path: None for g in groups for f in (g.primary, *g.members)}))
            total = len(new_files)
            progress.total = total
            progress.bytes_total = sum(f.size_bytes for f in new_files)
            report_progress("")
            for group in groups:
                grp = group.members
                if cancel_event.is_set():
                    # Stop at a group boundary so no group is left half-copied; what is already
                    # imported stays imported and tracked.
                    cancelled = True
                    break
                primary = group.primary
                primary_exif = exifs.get(str(primary.path), ExifData())
                _enrich_from_telemetry(primary, primary_exif, grp)
                folder = _dest_folder(library, client_label, project_name, primary, primary_exif)
                report_progress(primary.path.name)
                # Bytes stream in during the copy; the exact group size replaces them afterwards so a
                # retry or a rollback never makes the total drift.
                group_end = progress.bytes_done + sum(f.size_bytes for f in grp)
                dests = fsnames.reserve_group(folder, [f.path.name for f in grp])
                reqs = [CopyRequest(source=f.path, dest=d) for f, d in zip(grp, dests, strict=True)]
                try:
                    try:
                        reports = await self._copier.copy_group(reqs)
                    except Exception as exc:
                        logger.warning("Group copy failed (anchor {}): {}", primary.path.name, exc)
                        await bus.publish("ingest.error", {"filename": primary.path.name, "error": str(exc)})
                        stopped_reason = _fatal_reason(exc, scan.root, library)
                        if stopped_reason is not None:
                            # Every remaining file would fail the same way: stop now with a clear
                            # reason instead of logging thousands of identical errors.
                            failed += total - progress.done
                            break
                        failed += len(grp)
                        progress.done += len(grp)
                        progress.bytes_done = group_end
                        report_progress(primary.path.name)
                        continue
                    progress.bytes_done = group_end
                    for scanned, report in zip(grp, reports, strict=True):
                        exif = exifs.get(str(scanned.path), ExifData())
                        outcome = await self._persist(
                            scanned, report, hashes.get(scanned.path, ""), exif, project_id, scan.volume_uuid
                        )
                        if outcome == "persisted":
                            verified.append({"source": str(scanned.path), "content_hash": report.content_hash})
                            persisted += 1
                        elif outcome == "duplicate":
                            skipped += 1
                        else:
                            failed += 1
                        progress.done += 1
                        report_progress(scanned.path.name)
                        await bus.publish(
                            "ingest.progress",
                            {"done": progress.done, "total": total, "filename": scanned.path.name},
                        )
                finally:
                    fsnames.release(dests)
            status = (
                "cancelled" if cancelled else "interrupted" if stopped_reason else "partial" if failed else "completed"
            )
        except Exception as exc:
            await bus.publish("ingest.error", {"project_id": project_id, "error": str(exc)})
            raise
        finally:
            _cancellations.pop(scan.volume_uuid, None)
            _active_destinations.pop(scan.volume_uuid, None)
            # Always move the session out of 'running', even if the body raised, so it never sticks
            # and the next boot's orphan sweep stays meaningful. session_row is None only if we failed
            # before creating it (e.g. unknown project) -- nothing to close out then.
            if session_row is not None:

                async with get_session() as s:
                    row = await s.get(ScanSession, session_row.id)
                    if row is not None:
                        row.status = status
                        row.ended_at = utcnow()
                        await s.commit()

        await bus.publish(
            "ingest.completed",
            {
                "project_id": project_id,
                "persisted": persisted,
                "skipped_dupes": skipped,
                "failed": failed,
                "cancelled": cancelled,
                "stopped_reason": stopped_reason,
            },
        )
        try:
            from app.services.memory import record_ingestion

            await record_ingestion(project_id, persisted, progress.bytes_done)
        except Exception as exc:
            logger.warning("Memory hook failed (non-blocking): {}", exc)
        return {
            "persisted": persisted,
            "skipped_dupes": skipped,
            "failed": failed,
            "cancelled": cancelled,
            "stopped_reason": stopped_reason,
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
        - known content whose library file has vanished -> point the existing row at the new copy.
        """
        if await self._relink_vanished(scanned, report, project_id, volume_uuid):
            return "persisted"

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
                    alt = fsnames.reserve(dest.parent, dest.name)
                    try:
                        os.replace(dest, alt)
                        dest = alt
                        continue
                    except OSError:
                        pass
                    finally:
                        fsnames.release([alt])
                _safe_unlink(dest)
                if "content_hash" in msg or "uq_files_content" in msg:
                    logger.info("Persist dedup for {}: identical content already in library", scanned.path.name)
                    return "duplicate"
                logger.warning("Persist failed for {}: {}", scanned.path.name, exc)
                return "failed"
            except SQLAlchemyError as exc:
                # Locked/full database: drop the untracked copy and count one failure rather than
                # aborting the whole card.
                _safe_unlink(dest)
                logger.warning("Persist failed for {}: {}", scanned.path.name, exc)
                return "failed"
        _safe_unlink(dest)
        return "failed"

    async def _relink_vanished(
        self, scanned: ScannedFile, report: CopyReport, project_id: str, volume_uuid: str
    ) -> bool:
        async with get_session() as s:
            rows = (
                await s.execute(select(IngestedFile).where(IngestedFile.content_hash == report.content_hash))
            ).scalars().all()
            for row in rows:
                same_kind = (row.file_category == "sidecar") == (scanned.category == "sidecar")
                if not same_kind or row.dest_path == str(report.dest) or still_in_library(row.dest_path):
                    continue
                if scanned.category == "sidecar" and row.original_name != scanned.path.name:
                    continue
                row.dest_path = str(report.dest)
                row.project_id = project_id
                row.source_volume_uuid = volume_uuid
                row.ingested_at = utcnow()
                try:
                    await s.commit()
                except SQLAlchemyError:
                    await s.rollback()
                    return False
                logger.info("Restored vanished library file {}", scanned.path.name)
                return True
            # The row may already own this exact path (file deleted, then re-imported to the same place).
            own = next((r for r in rows if r.dest_path == str(report.dest)), None)
            if own is not None:
                own.project_id = project_id
                own.source_volume_uuid = volume_uuid
                own.ingested_at = utcnow()
                await s.commit()
                return True
        return False

    def _check_total_space(self, files: list[ScannedFile], library: Path) -> None:
        if not files:
            return
        total = sum(f.size_bytes for f in files)
        try:
            library.mkdir(parents=True, exist_ok=True)
            free = shutil.disk_usage(library).free
        except OSError as exc:
            raise DestinationUnavailableError(f"destination inaccessible : {library}") from exc
        if free < total * DISK_MARGIN:
            raise DiskFullError(
                f"need {int(total * DISK_MARGIN)} bytes for {len(files)} files, only {free} free"
            )

    async def _filter_duplicate_groups(
        self, files: list[ScannedFile], hashes: dict[Path, str]
    ) -> tuple[list[_Group], int]:
        """Group files by group_key and drop, member by member, what the library already holds.

        Deduping on the primary alone would lose data: importing a RAW first and the whole card
        later would skip the group and never copy the JPEG shot alongside it.

        hashes is populated with each kept file's partial_hash so the persistence step can reuse
        it instead of re-reading every file from the card a second time.
        """
        grouped: dict[str, list[ScannedFile]] = defaultdict(list)
        for f in files:
            grouped[f.group_key].append(f)

        keep: list[_Group] = []
        skipped = 0
        async with get_session() as s:
            for members in grouped.values():
                media = [f for f in members if f.category != "sidecar"]
                sidecars = [f for f in members if f.category == "sidecar"]
                fresh = [f for f in media if not await self._is_known(s, f, hashes)]
                known_media = len(media) - len(fresh)
                if known_media or not media:
                    # Part of the shot is already in the library, so its sidecars may be too.
                    fresh_sidecars = [f for f in sidecars if not await self._is_known(s, f, hashes)]
                else:
                    # Brand new shot: its sidecars always travel with it, even byte-identical ones.
                    fresh_sidecars = sidecars
                    for f in sidecars:
                        hashes[f.path] = await _partial_or_blank(f.path)
                fresh += fresh_sidecars
                skipped += len(members) - len(fresh)
                if fresh:
                    keep.append(_Group(primary=_primary_of(members), members=fresh))
        return keep, skipped

    async def _is_known(self, s: AsyncSession, f: ScannedFile, hashes: dict[Path, str]) -> bool:
        """Two-tier dedup (ADR 004). A partial-hash hit (first 1 MB + size) is only a candidate:
        distinct files can share a header and size (RAW bursts, same-camera clips), so it must be
        confirmed with the full content hash or we would silently drop new data."""
        partial = await _partial_or_blank(f.path)
        hashes[f.path] = partial
        if not partial:
            return False
        stmt = select(IngestedFile.content_hash, IngestedFile.dest_path).where(
            IngestedFile.partial_hash == partial
        )
        if f.category == "sidecar":
            # Identical sidecars legitimately accompany different clips; only the same name counts.
            stmt = stmt.where(IngestedFile.original_name == f.path.name)
        rows = (await s.execute(stmt)).all()
        candidates = {content for content, dest in rows if still_in_library(dest)}
        if not candidates:
            return False
        try:
            return await full_hash(f.path) in candidates
        except OSError:
            return False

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


async def _partial_or_blank(path: Path) -> str:
    """Blank for an unreadable file: the copy will fail and count it, instead of one bad sector
    aborting the analysis of the whole card."""
    try:
        return (await partial_hash(path))[0]
    except OSError as exc:
        logger.warning("Unreadable source {}: {}", path.name, exc)
        return ""


def still_in_library(dest_path: str) -> bool:
    """False only when the file is really gone. A file on an unplugged drive is presumed intact."""
    path = Path(dest_path)
    if path.exists():
        return True
    parts = path.parts
    if len(parts) > 2 and parts[1] == "Volumes":
        return not Path("/Volumes", parts[2]).exists()
    return False


def _fatal_reason(exc: Exception, source_root: Path, library: Path) -> str | None:
    if isinstance(exc, DiskFullError):
        return "disk_full"
    if not source_root.exists():
        return "card_ejected"
    if not library.exists():
        return "destination_lost"
    return None
