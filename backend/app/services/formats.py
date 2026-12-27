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

# GoPro names the proxy of GH010001.MP4 / GX010001.MP4 "GL010001.LRV": same number, other letter.
_GOPRO_CLIP = re.compile(r"^G[HXL](\d{6})$")

# .insv/.insp are Insta360 360 video/photo. .avi covers analog FPV DVR recordings.
VIDEO_EXT = {".mp4", ".mov", ".m4v", ".mxf", ".braw", ".r3d", ".mts", ".m2ts", ".webm", ".mkv", ".avi", ".insv",
             ".360", ".crm", ".nev", ".3gp", ".mpg", ".mpeg", ".wmv"}
PHOTO_EXT = {".jpg", ".jpeg", ".heic", ".heif", ".png", ".tiff", ".tif", ".dng", ".insp",
             ".hif", ".webp", ".gif", ".bmp"}
RAW_EXT = {".cr2", ".cr3", ".nef", ".arw", ".raf", ".rw2", ".orf", ".pef", ".srw", ".3fr", ".gpr",
           ".nrw", ".crw", ".sr2", ".srf", ".x3f", ".iiq", ".rwl", ".erf", ".mrw"}
AUDIO_EXT = {".wav", ".bwf", ".aif", ".aiff", ".mp3", ".m4a", ".aac", ".flac", ".alac", ".ogg", ".opus"}
# .srt = DJI telemetry captions, .lrf = DJI low-res proxy, .lrv = GoPro/Insta360 low-res proxy.
SIDECAR_EXT = {".xmp", ".dop", ".thm", ".lrv", ".lrf", ".srt", ".moi", ".cpi", ".bim", ".mhl", ".xml"}

# Mastering codecs that must never be re-encoded (ADR 006).
INTERMEDIATE_CODECS = {"prores", "dnxhd", "dnxhr", "dvcpro", "avc_intra", "braw", "r3d", "cfhd"}

# Containers that must never be re-encoded whatever the codec inside: camera RAW, and 360 files
# whose second lens and gyro tracks an ordinary transcode would drop.
UNCOMPRESSIBLE_EXT = {".braw", ".r3d", ".crm", ".nev", ".insv", ".360"}

# QuickTime fourcc (exiftool CompressorID) -> codec name, matched on the lowercased prefix.
_FOURCC_PREFIXES: tuple[tuple[str, str], ...] = (
    ("apc", "prores"), ("ap4", "prores"), ("aprn", "prores"), ("aprh", "prores"),
    ("avdn", "dnxhd"), ("avdh", "dnxhr"),
    ("dvh", "dvcpro"), ("dvp", "dvcpro"), ("dv5", "dvcpro"),
    ("ai1", "avc_intra"), ("ai5", "avc_intra"),
    ("brw", "braw"), ("brh", "braw"), ("brs", "braw"), ("brst", "braw"),
    ("cfhd", "cfhd"),
    ("avc", "h264"), ("hvc", "hevc"), ("hev", "hevc"), ("dvhe", "hevc"),
    ("av01", "av1"), ("vp09", "vp9"),
)

# Ordered most-specific first; match_camera_structure returns the first whose tokens all appear in
# the path. Ids are stable (persisted, used by detection); human labels live in DEVICE_LABELS.
CAMERA_STRUCTURES: list[tuple[str, tuple[str, ...]]] = [
    ("sony_m4root", ("PRIVATE", "M4ROOT")),
    ("sony_xdroot", ("PRIVATE", "XDROOT")),
    ("gopro", ("GOPRO",)),
    ("panasonic_avchd", ("PRIVATE", "AVCHD")),
    ("insta360", ("DCIM", "Camera01")),
    ("dji", ("DCIM", "DJI_001")),
]

# DCF folders are numbered 100-999 and roll over as the card fills, so match the maker suffix rather
# than only the first folder.
_DCF_FOLDER = re.compile(r"^\d{3}(CANON|EOS1D|EOSR\w|GOPRO|MEDIA|APPLE)$")
_DCF_MAKERS = {"GOPRO": "gopro", "MEDIA": "dji", "APPLE": "iphone"}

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
    if "DCIM" in parts:
        for part in parts:
            dcf = _DCF_FOLDER.match(part)
            if dcf:
                return _DCF_MAKERS.get(dcf.group(1), "canon")
    return None


def codec_name(raw: str | None) -> str | None:
    """Normalise a container fourcc to the codec name used by ffprobe and our protection list."""
    if not raw:
        return None
    key = raw.strip().lower()
    for prefix, name in _FOURCC_PREFIXES:
        if key.startswith(prefix):
            return name
    return key or None


def sidecar_group_key(path: PurePath) -> str:
    """Files that should travel together share the same stem under the same folder."""
    stem = path.stem
    insta = _INSTA360_CLIP.match(stem)
    if insta:
        return str(path.parent / f"insta360_{insta.group(1)}")
    gopro = _GOPRO_CLIP.match(stem)
    if gopro:
        return str(path.parent / f"gopro_{gopro.group(1)}")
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
    # Filesystems cap a component at 255 BYTES: 120 emoji or CJK characters would overflow it.
    while len(cleaned) > 120 or len(cleaned.encode("utf-8")) > 240:
        cleaned = cleaned[:-1]
    return cleaned.rstrip(". ") or fallback
