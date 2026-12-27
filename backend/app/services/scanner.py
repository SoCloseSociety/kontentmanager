"""Recursive scanner. Produces a ScanResult with per-file metadata + group assignments.

Intentionally synchronous-with-thread offload: os.walk is not async-friendly and the
bottleneck is disk I/O anyway. We keep the scan itself off the event loop via `to_thread`.
"""

from __future__ import annotations

import asyncio
import os
import unicodedata
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path

from app.core.logger import logger
from app.services import formats
from app.services.events import bus
from app.utils.clock import utcnow


@dataclass(slots=True)
class ScannedFile:
    path: Path
    relative_path: str
    size_bytes: int
    mtime: datetime
    ext: str
    category: str | None
    camera_structure: str | None
    group_key: str


@dataclass(slots=True)
class ScanResult:
    volume_uuid: str
    root: Path
    files: list[ScannedFile] = field(default_factory=list)
    total_bytes: int = 0
    started_at: datetime = field(default_factory=utcnow)
    ended_at: datetime | None = None

    def category_counts(self) -> dict[str, int]:
        counts: dict[str, int] = {}
        for f in self.files:
            key = f.category or "other"
            counts[key] = counts.get(key, 0) + 1
        return counts


class Scanner:
    async def scan(self, root: Path, volume_uuid: str, include_other: bool = False) -> ScanResult:
        await bus.publish("scan.started", {"volume_uuid": volume_uuid, "root": str(root)})
        result = await asyncio.to_thread(self._scan_sync, root, volume_uuid, include_other)
        result.ended_at = utcnow()
        await bus.publish(
            "scan.finished",
            {
                "volume_uuid": volume_uuid,
                "total_files": len(result.files),
                "total_bytes": result.total_bytes,
            },
        )
        logger.info("Scan {}: {} files, {} bytes", root, len(result.files), result.total_bytes)
        return result

    def _scan_sync(self, root: Path, volume_uuid: str, include_other: bool) -> ScanResult:
        result = ScanResult(volume_uuid=volume_uuid, root=root)
        for dirpath, dirnames, filenames in os.walk(root):
            dirnames[:] = [d for d in dirnames if not formats.is_ignored(Path(dirpath) / d)]
            for fname in filenames:
                full = Path(dirpath) / fname
                if formats.is_ignored(full):
                    continue
                # Skip symlinks: stat() would follow them and we could copy a file living outside the
                # volume. The browser already refuses to leave the mount; the import path must match.
                if full.is_symlink():
                    continue
                try:
                    st = full.stat()
                except OSError:
                    continue
                if not st.st_size:
                    continue
                ext = full.suffix.lower()
                category = formats.categorize(ext)
                if category is None:
                    # Generic mode lets the app serve plain files and folders, not just rushes.
                    if not include_other:
                        continue
                    category = "other"
                # NFC so a group key is stable regardless of how the filesystem encoded accents.
                rel = unicodedata.normalize("NFC", str(full.relative_to(root)))
                scanned = ScannedFile(
                    path=full,
                    relative_path=rel,
                    size_bytes=st.st_size,
                    mtime=datetime.fromtimestamp(st.st_mtime),
                    ext=ext,
                    category=category,
                    camera_structure=formats.match_camera_structure(full),
                    group_key=formats.sidecar_group_key(Path(rel)),
                )
                result.files.append(scanned)
                result.total_bytes += st.st_size
        return result
