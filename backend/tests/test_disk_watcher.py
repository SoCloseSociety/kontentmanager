from __future__ import annotations

import sys
from pathlib import Path

import pytest

pytestmark = pytest.mark.skipif(sys.platform != "darwin", reason="DiskArbitration is macOS only")


def test_cards_without_serial_stay_distinct(monkeypatch: pytest.MonkeyPatch) -> None:
    import CoreFoundation
    from app.services import disk_watcher_darwin as dw

    zero = CoreFoundation.CFUUIDCreateFromString(None, "00000000-0000-0000-0000-000000000000")
    real = CoreFoundation.CFUUIDCreateFromString(None, "5AB574E6-042C-3403-97F8-10425C45E09C")

    def describe(uuid: object, name: str) -> dict[str, object]:
        desc = {"DAVolumeUUID": uuid, "DAVolumeName": name, "DAMediaSize": 64_000_000_000}
        monkeypatch.setattr(dw.DiskArbitration, "DADiskCopyDescription", lambda _disk: desc)
        return dw._describe(None, Path("/Volumes") / name)

    assert describe(real, "A")["volume_uuid"] == "5AB574E6-042C-3403-97F8-10425C45E09C"
    a, b = describe(zero, "A")["volume_uuid"], describe(zero, "B")["volume_uuid"]
    assert a != b
    assert str(a).startswith("nouuid-")
    assert describe(zero, "A")["volume_uuid"] == a
