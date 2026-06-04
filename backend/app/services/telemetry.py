"""Parse DJI .SRT telemetry sidecars.

DJI cameras (Avata, Mavic, Air) write a per-clip .SRT next to the .MP4 when captions are enabled.
Each subtitle block carries flight telemetry. The exact field layout varies by firmware, so we parse
defensively with regexes and only return what is present. The headline use is recovering a GPS point
for drone clips, whose MP4 container usually has no GPS of its own, so the footage becomes
location-aware for project detection and the map.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path

# [latitude: 48.8584] [longitude: 2.2945]  OR  GPS(2.2945,48.8584,...)  OR  GPS (lat, lon, alt)
_LAT = re.compile(r"latitude\s*[:=]?\s*(-?\d+\.\d+)", re.IGNORECASE)
_LON = re.compile(r"longitude\s*[:=]?\s*(-?\d+\.\d+)", re.IGNORECASE)
_GPS_TUPLE = re.compile(r"GPS\s*[(\[]\s*(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)\s*(?:,\s*(-?\d+\.?\d*))?")
_REL_ALT = re.compile(r"rel_alt\s*[:=]?\s*(-?\d+\.?\d*)", re.IGNORECASE)
_ABS_ALT = re.compile(r"abs_alt\s*[:=]?\s*(-?\d+\.?\d*)", re.IGNORECASE)
_ISO = re.compile(r"\biso\s*[:=]?\s*(\d+)", re.IGNORECASE)


@dataclass(slots=True)
class Telemetry:
    gps_lat: float | None = None
    gps_lng: float | None = None
    max_rel_alt_m: float | None = None
    max_abs_alt_m: float | None = None
    iso_min: int | None = None
    iso_max: int | None = None
    samples: int = 0


def parse_srt(path: Path, max_bytes: int = 4 * 1024 * 1024) -> Telemetry:
    """Parse a DJI SRT. Reads at most max_bytes (telemetry is dense; the head is representative)."""
    try:
        text = path.read_text(encoding="utf-8", errors="ignore")[:max_bytes]
    except OSError:
        return Telemetry()
    return parse_srt_text(text)


def parse_srt_text(text: str) -> Telemetry:
    t = Telemetry()
    rel_alts: list[float] = []
    abs_alts: list[float] = []
    isos: list[int] = []
    for line in text.splitlines():
        tup = _GPS_TUPLE.search(line)
        if tup:
            # DJI's GPS(lon,lat,alt) ordering is longitude-first.
            lon, lat = float(tup.group(1)), float(tup.group(2))
            if t.gps_lat is None:
                t.gps_lat, t.gps_lng = lat, lon
            t.samples += 1
        else:
            lat_m, lon_m = _LAT.search(line), _LON.search(line)
            if lat_m and lon_m:
                if t.gps_lat is None:
                    t.gps_lat = float(lat_m.group(1))
                    t.gps_lng = float(lon_m.group(1))
                t.samples += 1
        if (m := _REL_ALT.search(line)):
            rel_alts.append(float(m.group(1)))
        if (m := _ABS_ALT.search(line)):
            abs_alts.append(float(m.group(1)))
        if (m := _ISO.search(line)):
            isos.append(int(m.group(1)))
    if rel_alts:
        t.max_rel_alt_m = max(rel_alts)
    if abs_alts:
        t.max_abs_alt_m = max(abs_alts)
    if isos:
        t.iso_min, t.iso_max = min(isos), max(isos)
    return t
