"""exiftool wrapper. Batch mode via -stay_open to amortize startup cost.

exiftool binary resolution order:
  1. bundled at backend/bundled_bins/exiftool/exiftool
  2. /usr/local/bin/exiftool (Homebrew)
  3. exiftool on PATH

Returns a dict per input path. Missing keys mean the tag was absent.
"""

from __future__ import annotations

import asyncio
import json
import os
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any

from app.core.logger import logger

REPO_ROOT = Path(__file__).resolve().parents[3]
BUNDLED_EXIFTOOL = REPO_ROOT / "backend" / "bundled_bins" / "exiftool" / "exiftool"

RELEVANT_TAGS = (
    "Make",
    "Model",
    "DateTimeOriginal",
    "CreateDate",
    "GPSLatitude",
    "GPSLongitude",
    "Duration",
    "ImageWidth",
    "ImageHeight",
    "VideoFrameRate",
    "VideoCodec",
    "AudioCodec",
    "AvgBitrate",
    "MIMEType",
    "OffsetTime",
)


@dataclass(slots=True)
class ExifData:
    make: str | None = None
    model: str | None = None
    capture_date: datetime | None = None
    gps_lat: float | None = None
    gps_lng: float | None = None
    duration_sec: float | None = None
    width: int | None = None
    height: int | None = None
    codec: str | None = None
    mime_type: str | None = None
    bitrate: int | None = None
    tz_offset: int | None = None
    raw: dict[str, object] | None = None


def _binary() -> str | None:
    if BUNDLED_EXIFTOOL.exists():
        return str(BUNDLED_EXIFTOOL)
    for candidate in ("/usr/local/bin/exiftool", "/opt/homebrew/bin/exiftool"):
        if os.path.exists(candidate):
            return candidate
    return "exiftool"


# Cap files per exiftool call so the argv never approaches ARG_MAX (~1 MB on macOS); a few hundred
# long unicode paths would otherwise overflow it and crash the whole ingestion.
_BATCH = 200


async def read_many(paths: list[Path]) -> dict[str, ExifData]:
    if not paths:
        return {}
    binary = _binary()
    if binary is None:
        logger.warning("exiftool not available, skipping metadata enrichment")
        return {str(p): ExifData() for p in paths}

    out: dict[str, ExifData] = {}
    for start in range(0, len(paths), _BATCH):
        batch = paths[start : start + _BATCH]
        out.update(await _read_batch(binary, batch))
    for p in paths:
        out.setdefault(str(p), ExifData())
    return out


async def _read_batch(binary: str, paths: list[Path]) -> dict[str, ExifData]:
    args = [binary, "-j", "-n", "-charset", "utf8", "-api", "largefilesupport=1"]
    args.extend(f"-{tag}" for tag in RELEVANT_TAGS)
    args.extend(str(p) for p in paths)
    try:
        proc = await asyncio.create_subprocess_exec(
            *args,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        stdout, stderr = await proc.communicate()
    except OSError as exc:
        logger.warning("exiftool could not run for {} files: {}", len(paths), exc)
        return {str(p): ExifData() for p in paths}
    if proc.returncode != 0:
        logger.warning("exiftool failed rc={}: {}", proc.returncode, stderr.decode(errors="ignore")[:400])
        return {str(p): ExifData() for p in paths}
    try:
        data = json.loads(stdout.decode("utf-8", errors="ignore") or "[]")
    except json.JSONDecodeError:
        return {str(p): ExifData() for p in paths}

    out: dict[str, ExifData] = {}
    for entry in data:
        source = entry.get("SourceFile")
        if source:
            out[source] = _from_entry(entry)
    return out


def _from_entry(entry: dict[str, Any]) -> ExifData:
    return ExifData(
        make=_s(entry.get("Make")),
        model=_s(entry.get("Model")),
        capture_date=_parse_date(entry.get("DateTimeOriginal") or entry.get("CreateDate")),
        gps_lat=_f(entry.get("GPSLatitude")),
        gps_lng=_f(entry.get("GPSLongitude")),
        duration_sec=_f(entry.get("Duration")),
        width=_i(entry.get("ImageWidth")),
        height=_i(entry.get("ImageHeight")),
        codec=_s(entry.get("VideoCodec") or entry.get("AudioCodec")),
        mime_type=_s(entry.get("MIMEType")),
        bitrate=_i(entry.get("AvgBitrate")),
        tz_offset=_parse_tz(entry.get("OffsetTime")),
        raw=entry,
    )


def _s(v: Any) -> str | None:
    if v is None:
        return None
    return str(v)


def _f(v: Any) -> float | None:
    try:
        return float(v) if v is not None else None
    except (TypeError, ValueError):
        return None


def _i(v: Any) -> int | None:
    try:
        return int(v) if v is not None else None
    except (TypeError, ValueError):
        return None


def _parse_date(v: Any) -> datetime | None:
    if not v:
        return None
    s = str(v).replace(":", "-", 2)
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%dT%H:%M:%S"):
        try:
            return datetime.strptime(s[: len(fmt) + 2], fmt)
        except ValueError:
            continue
    return None


def _parse_tz(v: Any) -> int | None:
    if not v:
        return None
    s = str(v)
    if not s or len(s) < 3:
        return None
    try:
        sign = -1 if s.startswith("-") else 1
        hours, minutes = s.lstrip("+-").split(":")
        return sign * (int(hours) * 60 + int(minutes))
    except (ValueError, IndexError):
        return None
