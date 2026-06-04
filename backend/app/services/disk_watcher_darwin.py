"""DiskArbitration bridge for macOS. Only imported on Darwin.

Why isolated: pyobjc imports fail on Linux CI, and we don't want to pay the startup cost
of loading Cocoa frameworks when running unit tests.

Approach: we poll /Volumes every 2s and enrich each mount with a DiskArbitration description
(real DAVolumeUUID, device model, filesystem, size). This is deliberate over the callback API:
  - DARegisterDiskAppearedCallback only fires for disks that appear *after* registration, so a
    card already inserted when the app launches would never be reported.
  - The callbacks require a live CFRunLoop or a real dispatch queue on the registering thread,
    which does not compose with the asyncio loop the rest of the backend runs on.
Polling sidesteps both while still yielding real UUIDs (needed for level-1 card mappings), and
the 300ms debounce in DiskWatcher already smooths any flapping.
"""

from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import Any

try:
    import CoreFoundation
    import DiskArbitration
    import Foundation
except ImportError as exc:
    raise RuntimeError("pyobjc frameworks not available") from exc


Callback = Callable[[str, dict[str, Any]], Awaitable[None]]


def _uuid_str(value: Any) -> str | None:
    """DAVolumeUUID is a CFUUIDRef. str() of it embeds the live pointer address, which changes
    every poll and would make the same card look like a new volume each cycle. Render the
    canonical 8-4-4-4-12 string instead so the UUID is stable across polls and sessions."""
    if value is None:
        return None
    canonical = CoreFoundation.CFUUIDCreateString(None, value)
    return str(canonical) if canonical else None


def _mount_path(desc: dict[str, Any], fallback: Path) -> str:
    """DAVolumePath is an NSURL (file:///Volumes/Foo/); the rest of the app needs a plain path."""
    url = desc.get("DAVolumePath")
    if url is not None:
        path = url.path()
        if path:
            return str(path)
    return str(fallback)


def _describe(disk: Any, mount: Path) -> dict[str, Any]:
    desc = DiskArbitration.DADiskCopyDescription(disk) or {}
    return {
        "volume_uuid": _uuid_str(desc.get("DAVolumeUUID")),
        "volume_name": str(desc.get("DAVolumeName") or "") or None,
        "device_model": (str(desc.get("DADeviceModel") or "").strip()) or None,
        "filesystem": str(desc.get("DAVolumeKind") or "") or None,
        "size_bytes": int(desc.get("DAMediaSize") or 0) or None,
        "mount_point": _mount_path(desc, mount),
    }


def _enumerate(session: Any) -> dict[str, dict[str, Any]]:
    """Map volume_uuid -> description for every currently mounted volume under /Volumes."""
    found: dict[str, dict[str, Any]] = {}
    try:
        mounts = list(Path("/Volumes").iterdir())
    except FileNotFoundError:
        return found
    for mount in mounts:
        try:
            if not mount.is_dir():
                continue
        except OSError:
            continue
        url = Foundation.NSURL.fileURLWithPath_(str(mount))
        disk = DiskArbitration.DADiskCreateFromVolumePath(None, session, url)
        if disk is None:
            continue
        info = _describe(disk, mount)
        uuid = info["volume_uuid"]
        if uuid:
            found[uuid] = info
    return found


async def run_native_loop(on_change: Callback) -> None:
    session = DiskArbitration.DASessionCreate(None)
    known: dict[str, dict[str, Any]] = {}
    while True:
        current = await asyncio.to_thread(_enumerate, session)
        for uuid, info in current.items():
            if uuid not in known:
                await on_change("appeared", info)
        for uuid in list(known):
            if uuid not in current:
                await on_change("disappeared", {"volume_uuid": uuid})
        known = current
        await asyncio.sleep(2.0)
