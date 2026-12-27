"""Memory hook. Writes aggregated stats to usage_patterns + regenerates
.claude/learning/user-patterns.md after each ingestion.

Stores only aggregated counts. Never stores filenames or paths.
"""

from __future__ import annotations

import asyncio
import json
import sys
from collections import Counter
from pathlib import Path

from sqlalchemy import func, select

from app.db.models import IngestedFile, Project, UsagePattern
from app.db.session import get_session
from app.utils.clock import utcnow
from app.utils.ids import new_id

REPO_ROOT = Path(__file__).resolve().parents[3]
PATTERNS_MD = REPO_ROOT / ".claude" / "learning" / "user-patterns.md"


_CURATED_HEADING = "## Observations qualitatives"


async def record_ingestion(project_id: str, files_count: int, total_bytes: int) -> None:
    payload = {"project_id": project_id, "files": files_count, "bytes": total_bytes}
    async with get_session() as s:
        s.add(UsagePattern(id=new_id("usp_"), pattern_type="ingestion", payload_json=json.dumps(payload)))
        await s.commit()
    # The notes only exist in a source checkout. In a packaged .app the same relative path falls
    # inside the bundle, and writing there breaks its code signature.
    if not getattr(sys, "frozen", False) and PATTERNS_MD.parent.is_dir():
        await regenerate_markdown()


async def regenerate_markdown() -> None:
    async with get_session() as s:
        active = (await s.execute(select(func.count()).select_from(Project).where(Project.status == "active"))).scalar_one()
        archived = (await s.execute(select(func.count()).select_from(Project).where(Project.status == "archived"))).scalar_one()
        total_files = (await s.execute(select(func.count()).select_from(IngestedFile))).scalar_one()
        cat_rows = (await s.execute(select(IngestedFile.file_category, func.count()).group_by(IngestedFile.file_category))).all()
        by_category: dict[str | None, int] = {row[0]: row[1] for row in cat_rows}
        top_cams_rows = (
            await s.execute(
                select(IngestedFile.camera_model, func.count())
                .where(IngestedFile.camera_model.is_not(None))
                .group_by(IngestedFile.camera_model)
            )
        ).all()
        cams: dict[str, int] = {str(row[0]): row[1] for row in top_cams_rows}
        top_cams = Counter(cams).most_common(5)
        ingestions = (await s.execute(select(func.count()).select_from(UsagePattern).where(UsagePattern.pattern_type == "ingestion"))).scalar_one()

    text = f"""# User patterns (auto-generated + curated)

Ce fichier est mis à jour automatiquement par le hook post-ingestion
(`backend/app/services/memory.py`). Pas de télémétrie, pas de filename. Pure agrégation locale.

Dernière regénération : {utcnow().isoformat(timespec='seconds')}Z

## Stats agrégées

### Ingestion

- Nombre total d'ingestions loggées : {ingestions}

### Projets

- Projets actifs : {active}
- Projets archivés : {archived}
- Total fichiers ingérés : {total_files}

### Types de fichiers

- Vidéo : {by_category.get('video', 0)}
- Photo : {by_category.get('photo', 0)}
- RAW : {by_category.get('raw', 0)}
- Audio : {by_category.get('audio', 0)}
- Sidecar : {by_category.get('sidecar', 0)}

### Caméras (top 5 par volume ingéré)

"""
    if top_cams:
        for model, count in top_cams:
            text += f"- {model} : {count}\n"
    else:
        text += "_Aucune caméra identifiée pour l'instant._\n"

    def _write() -> None:
        # The last section is hand-written: carry it over instead of resetting it on every import.
        curated = f"{_CURATED_HEADING}\n\n_Compléter manuellement au fil de l'usage._\n"
        if PATTERNS_MD.exists():
            _, found, tail = PATTERNS_MD.read_text(encoding="utf-8").partition(_CURATED_HEADING)
            if found:
                curated = found + tail
        PATTERNS_MD.write_text(f"{text}\n{curated}", encoding="utf-8")

    await asyncio.to_thread(_write)
