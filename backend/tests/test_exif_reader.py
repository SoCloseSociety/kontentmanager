"""exif_reader date parsing: tolerant of exiftool's many timestamp shapes, no fixed-length slicing."""

from __future__ import annotations

from datetime import datetime

import pytest
from app.services.exif_reader import _parse_date


@pytest.mark.parametrize(
    "raw,expected",
    [
        ("2024:01:15 13:45:30", datetime(2024, 1, 15, 13, 45, 30)),
        ("2024:01:15 13:45:30.123", datetime(2024, 1, 15, 13, 45, 30)),  # sub-seconds ignored
        ("2024:01:15 13:45:30+01:00", datetime(2024, 1, 15, 13, 45, 30)),  # timezone ignored
        ("2024-01-15T13:45:30", datetime(2024, 1, 15, 13, 45, 30)),  # ISO 'T' separator
        ("2024:01:15", datetime(2024, 1, 15, 0, 0, 0)),  # date only
        ("2024:01:15 13:45:30.45+02:00", datetime(2024, 1, 15, 13, 45, 30)),  # both
    ],
)
def test_parse_date_variants(raw: str, expected: datetime) -> None:
    assert _parse_date(raw) == expected


@pytest.mark.parametrize("raw", ["", None, "0000:00:00 00:00:00", "garbage", "   "])
def test_parse_date_rejects_blank_or_invalid(raw: str | None) -> None:
    assert _parse_date(raw) is None
