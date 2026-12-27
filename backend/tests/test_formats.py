"""Format recognition and ignore list."""

from __future__ import annotations

from pathlib import PurePath

from app.services import formats


def test_categorize_basics() -> None:
    assert formats.categorize(".mp4") == "video"
    assert formats.categorize(".cr3") == "raw"
    assert formats.categorize(".heic") == "photo"
    assert formats.categorize(".wav") == "audio"
    assert formats.categorize(".xmp") == "sidecar"
    assert formats.categorize(".xyz") is None


def test_ignore_list() -> None:
    assert formats.is_ignored(PurePath(".DS_Store"))
    assert formats.is_ignored(PurePath("folder/._hidden.jpg"))
    assert not formats.is_ignored(PurePath("folder/photo.jpg"))


def test_sony_m4root_recognized() -> None:
    label = formats.match_camera_structure(PurePath("/volume/PRIVATE/M4ROOT/CLIP/abc.mxf"))
    assert label == "sony_m4root"


def test_sidecar_group_key_shares_stem() -> None:
    a = formats.sidecar_group_key(PurePath("DCIM/100CANON/IMG_0001.CR3"))
    b = formats.sidecar_group_key(PurePath("DCIM/100CANON/IMG_0001.xmp"))
    assert a == b


def test_sony_clip_sidecar_groups_with_clip() -> None:
    clip = formats.sidecar_group_key(PurePath("PRIVATE/M4ROOT/CLIP/C0002.MP4"))
    sidecar = formats.sidecar_group_key(PurePath("PRIVATE/M4ROOT/CLIP/C0002M01.XML"))
    assert clip == sidecar == "PRIVATE/M4ROOT/CLIP/C0002"


def test_non_sony_stem_is_not_stripped() -> None:
    # A regular clip whose name merely contains an M-digits run must not be mangled.
    key = formats.sidecar_group_key(PurePath("DCIM/100GOPRO/GX010001.MP4"))
    assert key == "DCIM/100GOPRO/gopro_010001"


def test_gear_extensions_recognized() -> None:
    assert formats.categorize(".insv") == "video"  # Insta360 360 video
    assert formats.categorize(".insp") == "photo"  # Insta360 360 photo
    assert formats.categorize(".srt") == "sidecar"  # DJI telemetry
    assert formats.categorize(".lrf") == "sidecar"  # DJI low-res proxy
    assert formats.categorize(".gpr") == "raw"  # GoPro RAW
    assert formats.categorize(".avi") == "video"  # analog FPV DVR


def test_gear_structures_recognized() -> None:
    assert formats.match_camera_structure(PurePath("/v/DCIM/Camera01/VID_001.insv")) == "insta360"
    assert formats.match_camera_structure(PurePath("/v/DCIM/100MEDIA/DJI_0001.MP4")) == "dji"
    assert formats.match_camera_structure(PurePath("/v/DCIM/100APPLE/IMG_0001.HEIC")) == "iphone"


def test_insta360_pieces_group_by_timestamp() -> None:
    base = "DCIM/Camera01"
    hi = formats.sidecar_group_key(PurePath(f"{base}/VID_20250103_142233_00_001.insv"))
    lens2 = formats.sidecar_group_key(PurePath(f"{base}/VID_20250103_142233_10_001.insv"))
    part2 = formats.sidecar_group_key(PurePath(f"{base}/VID_20250103_142233_00_002.insv"))
    proxy = formats.sidecar_group_key(PurePath(f"{base}/LRV_20250103_142233_00_001.lrv"))
    assert hi == lens2 == part2 == proxy == f"{base}/insta360_20250103_142233"


def test_dji_sidecars_group_with_clip() -> None:
    # DJI clip + telemetry + proxy already share a stem, so they travel together as-is.
    base = "DCIM/100MEDIA/DJI_0042"
    assert formats.sidecar_group_key(PurePath(base + ".MP4")) == base
    assert formats.sidecar_group_key(PurePath(base + ".SRT")) == base
    assert formats.sidecar_group_key(PurePath(base + ".LRF")) == base


def test_friendly_device_names() -> None:
    assert formats.friendly_device("SONY", "ZV-E10M2", "sony_m4root") == "Sony ZV-E10M2"
    assert formats.friendly_device(None, None, "sony_m4root") == "Sony"
    assert formats.friendly_device(None, None, "insta360") == "Insta360"
    assert formats.friendly_device(None, None, "dji") == "DJI"
    assert formats.friendly_device("Apple", "iPhone 17 Pro Max", "iphone") == "Apple iPhone 17 Pro Max"
    assert formats.friendly_device(None, None, None) == "Appareil inconnu"


def test_safe_component_strips_fs_hostile_chars() -> None:
    assert formats.safe_component("A/B:C*?") == "ABC"
    assert formats.safe_component("  spaced   out  ") == "spaced out"
    assert formats.safe_component("") == "Sans nom"


def test_device_family() -> None:
    assert formats.device_family(None, None, "dji") == "drone"
    assert formats.device_family(None, None, "insta360") == "camera360"
    assert formats.device_family(None, None, "gopro") == "action"
    assert formats.device_family("SONY", "A7", None) == "camera"


def test_recommended_compression_per_device() -> None:
    assert formats.recommended_compression(None, None, "dji") == "aggressive"
    assert formats.recommended_compression(None, None, "insta360") == "aggressive"
    assert formats.recommended_compression("SONY", "ZV-E10M2", "sony_m4root") == "archive"
    assert formats.recommended_compression("Apple", "iPhone", "iphone") == "balanced"


def test_codec_name_maps_container_fourcc() -> None:
    for fourcc in ("apch", "apcn", "apco", "ap4h"):
        assert formats.codec_name(fourcc) == "prores"
    assert formats.codec_name("AVdn") == "dnxhd"
    assert formats.codec_name("avc1") == "h264"
    assert formats.codec_name("hvc1") == "hevc"
    assert formats.codec_name(None) is None


def test_gopro_proxy_groups_with_its_clip() -> None:
    clip = formats.sidecar_group_key(PurePath("DCIM/100GOPRO/GX010001.MP4"))
    assert formats.sidecar_group_key(PurePath("DCIM/100GOPRO/GL010001.LRV")) == clip
    assert formats.sidecar_group_key(PurePath("DCIM/100GOPRO/GL010002.LRV")) != clip


def test_rolled_over_dcf_folders_are_recognized() -> None:
    assert formats.match_camera_structure(PurePath("/v/DCIM/137APPLE/IMG_1.HEIC")) == "iphone"
    assert formats.match_camera_structure(PurePath("/v/DCIM/102CANON/IMG_1.CR3")) == "canon"
    assert formats.match_camera_structure(PurePath("/v/DCIM/101GOPRO/GH010001.MP4")) == "gopro"


def test_safe_component_fits_the_byte_limit() -> None:
    assert len(formats.safe_component("\U0001f3ac" * 200).encode()) <= 240
