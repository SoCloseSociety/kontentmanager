"""Format tables and camera structure recognition.

Single source of truth for file categorization + sidecar grouping.
"""

from __future__ import annotations

import re
from pathlib import PurePath

# Sony writes a per-clip metadata sidecar named like the clip plus an "M01" suffix:
# clip C0002.MP4 -> sidecar C0002M01.XML, both in the same CLIP folder. Stripping the suffix
# lets the sidecar share a group key with its clip so they travel together during ingestion.
_SONY_CLIP_SIDECAR = re.compile(r"^(C\d{3,})M\d{2}$")

# Insta360 spreads one 360 recording across several files that must stay together: the high-res
# VID_*.insv (one per lens, and split into sequence parts on long clips) plus an LRV_*.lrv proxy,
# all sharing the capture timestamp. Photos use IMG_*.insp. Grouping by the timestamp (ignoring the
# VID/LRV/IMG prefix and the trailing lens/sequence numbers) reunites every piece of one shot.
_INSTA360_CLIP = re.compile(r"^(?:VID|LRV|IMG|PIC)_(\d{8}_\d{6})(?:_\d{2})?(?:_\d+)?$")

# .insv/.insp are Insta360 360 video/photo. .avi covers analog FPV DVR recordings.
VIDEO_EXT = {".mp4", ".mov", ".m4v", ".mxf", ".braw", ".r3d", ".mts", ".m2ts", ".webm", ".mkv", ".avi", ".insv"}
PHOTO_EXT = {".jpg", ".jpeg", ".heic", ".heif", ".png", ".tiff", ".tif", ".dng", ".insp"}
RAW_EXT = {".cr2", ".cr3", ".nef", ".arw", ".raf", ".rw2", ".orf", ".pef", ".srw", ".3fr", ".gpr"}
AUDIO_EXT = {".wav", ".bwf", ".aif", ".aiff", ".mp3", ".m4a", ".aac", ".flac", ".alac", ".ogg", ".opus"}
# .srt = DJI telemetry captions, .lrf = DJI low-res proxy, .lrv = GoPro/Insta360 low-res proxy.
SIDECAR_EXT = {".xmp", ".dop", ".thm", ".lrv", ".lrf", ".srt", ".moi", ".cpi", ".bim", ".mhl", ".xml"}

INTERMEDIATE_CODECS = {"prores", "dnxhd", "dnxhr", "dvcpro", "avc_intra", "braw", "r3d"}

# Ordered most-specific first; match_camera_structure returns the first whose tokens all appear in
# the path. Ids are stable (persisted, used by detection); human labels live in DEVICE_LABELS.
CAMERA_STRUCTURES: list[tuple[str, tuple[str, ...]]] = [
    ("canon", ("DCIM", "100CANON")),
    ("canon", ("DCIM", "100EOS1D")),
    ("sony_m4root", ("PRIVATE", "M4ROOT")),
    ("sony_xdroot", ("PRIVATE", "XDROOT")),
    ("gopro", ("DCIM", "100GOPRO")),
    ("gopro", ("GOPRO",)),
    ("panasonic_avchd", ("PRIVATE", "AVCHD")),
    ("insta360", ("DCIM", "Camera01")),
    ("dji", ("DCIM", "DJI_001")),
    ("dji", ("DCIM", "100MEDIA")),
    ("dji", ("DCIM", "101MEDIA")),
    ("iphone", ("DCIM", "100APPLE")),
]

# Structure id -> (human label, device family). Family drives icons/grouping in the UI and the
# top-level folder bucket when we cannot resolve a precise model from EXIF.
DEVICE_LABELS: dict[str, tuple[str, str]] = {
    "canon": ("Canon", "camera"),
    "sony_m4root": ("Sony", "camera"),
    "sony_xdroot": ("Sony", "camera"),
    "panasonic_avchd": ("Panasonic", "camera"),
    "gopro": ("GoPro", "action"),
    "insta360": ("Insta360", "camera360"),
    "dji": ("DJI", "drone"),
    "iphone": ("Apple iPhone", "phone"),
}

# EXIF "Make" values are SHOUTED inconsistently; map the common ones to a clean display brand.
_BRAND_CASE = {
    "sony": "Sony",
    "canon": "Canon",
    "nikon": "Nikon",
    "panasonic": "Panasonic",
    "fujifilm": "Fujifilm",
    "apple": "Apple",
    "dji": "DJI",
    "gopro": "GoPro",
    "insta360": "Insta360",
    "arashi vision": "Insta360",
}

IGNORED_NAMES = {
    ".DS_Store",
    ".Spotlight-V100",
    ".fseventsd",
    ".Trashes",
    ".TemporaryItems",
    "System Volume Information",
    "$RECYCLE.BIN",
    "FOUND.000",
}


def categorize(ext: str) -> str | None:
    ext = ext.lower()
    if ext in VIDEO_EXT:
        return "video"
    if ext in RAW_EXT:
        return "raw"
    if ext in PHOTO_EXT:
        return "photo"
    if ext in AUDIO_EXT:
        return "audio"
    if ext in SIDECAR_EXT:
        return "sidecar"
    return None


def is_ignored(path: PurePath) -> bool:
    if path.name.startswith("._"):
        return True
    return any(part in IGNORED_NAMES for part in path.parts)


def match_camera_structure(path: PurePath) -> str | None:
    parts = tuple(path.parts)
    for label, pattern in CAMERA_STRUCTURES:
        if all(token in parts for token in pattern):
            return label
    return None


def sidecar_group_key(path: PurePath) -> str:
    """Files that should travel together share the same stem under the same folder."""
    stem = path.stem
    insta = _INSTA360_CLIP.match(stem)
    if insta:
        return str(path.parent / f"insta360_{insta.group(1)}")
    sony = _SONY_CLIP_SIDECAR.match(stem)
    if sony:
        stem = sony.group(1)
    return str(path.parent / stem)


def _prettify_make(make: str) -> str:
    return _BRAND_CASE.get(make.strip().lower(), make.strip())


def friendly_device(make: str | None, model: str | None, structure: str | None) -> str:
    """A clean, human folder name for a device, stable across cameras, drones, phones and 360 rigs.

    Order of preference: precise EXIF model (prefixed with its brand when the model omits it),
    then the recognised card structure's brand, then a neutral fallback. The result is meant to be
    read by a human in Finder, so it keeps spaces and real capitalisation; the caller sanitises it
    for the filesystem.
    """
    if model:
        model = model.strip()
        brand = _prettify_make(make) if make else None
        if brand and brand.lower() not in model.lower():
            return f"{brand} {model}"
        return model
    if make:
        return _prettify_make(make)
    if structure and structure in DEVICE_LABELS:
        return DEVICE_LABELS[structure][0]
    return "Appareil inconnu"


# Recommended H.265 preset per device family. Drone/action/360 cameras produce a high volume of
# high-bitrate footage where space savings matter most; hero camera footage leans toward archival
# quality. Phones are middle-ground. These are suggestions surfaced in the UI, never automatic.
_COMPRESSION_HINT: dict[str, str] = {
    "drone": "aggressive",
    "action": "aggressive",
    "camera360": "aggressive",
    "phone": "balanced",
    "camera": "archive",
    "other": "balanced",
}


def recommended_compression(make: str | None, model: str | None, structure: str | None) -> str:
    return _COMPRESSION_HINT.get(device_family(make, model, structure), "balanced")


def device_family(make: str | None, model: str | None, structure: str | None) -> str:
    """Coarse device family (camera, drone, action, camera360, phone, other) for UI grouping."""
    if structure and structure in DEVICE_LABELS:
        return DEVICE_LABELS[structure][1]
    brand = (_prettify_make(make) if make else "").lower()
    if "dji" in brand:
        return "drone"
    if "gopro" in brand:
        return "action"
    if "insta360" in brand:
        return "camera360"
    if "apple" in brand:
        return "phone"
    if brand:
        return "camera"
    return "other"


_FS_FORBIDDEN = re.compile(r'[/\\:*?"<>|\x00-\x1f]')


def safe_component(name: str, fallback: str = "Sans nom") -> str:
    """Sanitise a single path component so it is valid on APFS, exFAT and HFS+ external drives.

    Strips characters that break exFAT (the common format for SD cards and portable disks),
    collapses whitespace, and trims trailing dots/spaces that Windows-formatted volumes reject.
    """
    cleaned = _FS_FORBIDDEN.sub("", name).strip().strip(".").strip()
    cleaned = re.sub(r"\s+", " ", cleaned)
    return cleaned[:120] or fallback
