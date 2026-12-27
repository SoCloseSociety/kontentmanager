"""3-level project detection. Scoring thresholds:
- level 1 (100): UUID mapping exists.
- level 2 (>=80 auto, 50-79 suggestion): probabilistic score across active projects.
- level 3 (<50): manual triage UI.

Score weights: camera match 40, date overlap 35, GPS <1km 15, volume name slug 10.
"""

from __future__ import annotations

import math
from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.schemas import DetectResult
from app.db.models import CardMapping, IngestedFile, Project
from app.db.session import get_session
from app.services.disk_watcher import disk_watcher
from app.services.exif_reader import ExifData
from app.utils.ids import slugify


@dataclass(slots=True)
class CandidateSignal:
    """Aggregate EXIF signal harvested from a freshly-scanned card."""

    camera_models: set[str]
    capture_dates: list[str]
    gps_points: list[tuple[float, float]]
    volume_name: str | None


class DetectionService:
    async def detect(self, volume_uuid: str, signal: CandidateSignal | None = None) -> DetectResult:
        async with get_session() as s:
            # A card linked to a project now in the trash must not be routed there.
            existing = (
                await s.execute(
                    select(CardMapping)
                    .join(Project, Project.id == CardMapping.project_id)
                    .where(CardMapping.volume_uuid == volume_uuid, Project.deleted_at.is_(None))
                )
            ).scalar_one_or_none()
            if existing is not None:
                return DetectResult(level=1, score=100, project_id=existing.project_id, candidates=[])

        if signal is None:
            card = next((c for c in disk_watcher.snapshot() if c.get("volume_uuid") == volume_uuid), None)
            signal = CandidateSignal(
                camera_models=set(),
                capture_dates=[],
                gps_points=[],
                volume_name=card.get("volume_name") if card else None,
            )

        candidates = await self._score_all_projects(signal)
        if not candidates:
            return DetectResult(level=3, score=0, candidates=[])
        best = candidates[0]
        if best["score"] >= 80:
            return DetectResult(level=2, score=best["score"], project_id=best["project_id"], candidates=candidates[:5])
        if best["score"] >= 50:
            return DetectResult(level=2, score=best["score"], project_id=None, candidates=candidates[:5])
        return DetectResult(level=3, score=best["score"], candidates=candidates[:5])

    async def _score_all_projects(self, signal: CandidateSignal) -> list[dict[str, Any]]:
        async with get_session() as s:
            projects = (
                await s.execute(
                    select(Project).where(Project.status == "active", Project.deleted_at.is_(None))
                )
            ).scalars().all()
            file_profiles = await self._project_profiles(s)

        results: list[dict[str, Any]] = []
        for p in projects:
            profile = file_profiles.get(p.id, {})
            score = 0
            if signal.camera_models and profile.get("cameras") and signal.camera_models & profile["cameras"]:
                score += 40
            if signal.capture_dates and profile.get("dates") and set(signal.capture_dates) & profile["dates"]:
                score += 35
            if signal.gps_points and profile.get("gps"):
                if _any_near(signal.gps_points, profile["gps"], km=1.0):
                    score += 15
            if signal.volume_name and p.slug and p.slug in slugify(signal.volume_name):
                score += 10
            if score > 0:
                results.append({"project_id": p.id, "project_name": p.name, "score": score})
        results.sort(key=lambda r: r["score"], reverse=True)
        return results

    async def _project_profiles(self, s: AsyncSession) -> dict[str, dict[str, Any]]:
        profiles: dict[str, dict[str, Any]] = defaultdict(lambda: {"cameras": set(), "dates": set(), "gps": set()})
        # Only the scored columns: full rows drag every file's EXIF JSON into memory on each scan.
        rows = (
            await s.execute(
                select(
                    IngestedFile.project_id,
                    IngestedFile.camera_model,
                    IngestedFile.capture_date,
                    IngestedFile.gps_lat,
                    IngestedFile.gps_lng,
                )
            )
        ).all()
        for r in rows:
            p = profiles[r.project_id]
            if r.camera_model:
                p["cameras"].add(r.camera_model)
            if r.capture_date:
                p["dates"].add(r.capture_date.date().isoformat())
            if r.gps_lat is not None and r.gps_lng is not None:
                # ~100 m grid: a thousand photos of one venue count as a single point.
                p["gps"].add((round(r.gps_lat, 3), round(r.gps_lng, 3)))
        return profiles


def _haversine_km(a: tuple[float, float], b: tuple[float, float]) -> float:
    lat1, lng1 = map(math.radians, a)
    lat2, lng2 = map(math.radians, b)
    dlat = lat2 - lat1
    dlng = lng2 - lng1
    h = math.sin(dlat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlng / 2) ** 2
    return 6371.0 * 2 * math.asin(math.sqrt(h))


def _any_near(src: Iterable[tuple[float, float]], dst: Iterable[tuple[float, float]], km: float) -> bool:
    for a in src:
        for b in dst:
            if _haversine_km(a, b) <= km:
                return True
    return False


def build_signal_from_exif(exifs: list[ExifData], volume_name: str | None) -> CandidateSignal:
    cams: set[str] = set()
    dates: list[str] = []
    gps: list[tuple[float, float]] = []
    for e in exifs:
        if e.model:
            cams.add(e.model)
        if e.capture_date:
            dates.append(e.capture_date.date().isoformat())
        if e.gps_lat is not None and e.gps_lng is not None:
            gps.append((e.gps_lat, e.gps_lng))
    return CandidateSignal(camera_models=cams, capture_dates=dates, gps_points=gps, volume_name=volume_name)
