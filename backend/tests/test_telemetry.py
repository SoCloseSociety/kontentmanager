"""DJI SRT telemetry parsing."""

from __future__ import annotations

from app.services.telemetry import parse_srt_text

# Modern DJI bracketed layout.
_BRACKET = """1
00:00:00,000 --> 00:00:00,033
[iso : 100] [latitude: 48.8584] [longitude: 2.2945] [rel_alt: 12.3 abs_alt: 110.5]

2
00:00:00,033 --> 00:00:00,066
[iso : 400] [latitude: 48.8585] [longitude: 2.2946] [rel_alt: 45.7 abs_alt: 143.9]
"""

# Older GPS(lon,lat,alt) tuple layout.
_TUPLE = """1
00:00:00,000 --> 00:00:00,033
GPS(2.2945,48.8584,18) BAROMETER:110.5
"""


def test_parse_bracket_layout() -> None:
    t = parse_srt_text(_BRACKET)
    assert round(t.gps_lat, 4) == 48.8584
    assert round(t.gps_lng, 4) == 2.2945
    assert t.max_rel_alt_m == 45.7
    assert t.max_abs_alt_m == 143.9
    assert t.iso_min == 100 and t.iso_max == 400
    assert t.samples == 2


def test_parse_tuple_layout_is_lon_first() -> None:
    t = parse_srt_text(_TUPLE)
    assert round(t.gps_lat, 4) == 48.8584
    assert round(t.gps_lng, 4) == 2.2945


def test_empty_srt_is_safe() -> None:
    t = parse_srt_text("")
    assert t.gps_lat is None and t.samples == 0
