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
import hashlib
from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import Any

try:
    import CoreFoundation
    import DiskArbitration
    import Foundation
except ImportError as exc:
    raise RuntimeError("pyobjc frameworks not available") from exc


from app.core.logger import logger

Callback = Callable[[str, dict[str, Any]], Awaitable[None]]


def _uuid_str(value: Any) -> str | None:
    """DAVolumeUUID is a CFUUIDRef. str() of it embeds the live pointer address, which changes
    every poll and would make the same card look like a new volume each cycle. Render the
    canonical 8-4-4-4-12 string instead so the UUID is stable across polls and sessions."""
    if value is None:
        return None
    canonical = str(CoreFoundation.CFUUIDCreateString(None, value) or "")
    # All zeros means "no serial": keeping it would make every such card the same volume.
    return canonical if canonical.strip("0-") else None


def _mount_path(desc: dict[str, Any], fallback: Path) -> str:
    """DAVolumePath is an NSURL (file:///Volumes/Foo/); the rest of the app needs a plain path."""
    url = desc.get("DAVolumePath")
    if url is not None:
        path = url.path()
        if path:
            return str(path)
    return str(fallback)


def _fallback_id(desc: dict[str, Any]) -> str | None:
    """Some cameras format cards with a zero serial, which leaves the volume without any UUID. Such a
    card must still show up, so derive a stable id from what identifies it best."""
    size = int(desc.get("DAMediaSize") or 0)
    if desc.get("DAVolumeNetwork") or not size:
        return None
    seed = f"{desc.get('DAVolumeName') or ''}|{size}|{desc.get('DAVolumeKind') or ''}"
    return "nouuid-" + hashlib.sha1(seed.encode()).hexdigest()[:16]


def _describe(disk: Any, mount: Path) -> dict[str, Any]:
    desc = DiskArbitration.DADiskCopyDescription(disk) or {}
    return {
        "volume_uuid": _uuid_str(desc.get("DAVolumeUUID")) or _fallback_id(desc),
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
        try:
            current = await asyncio.to_thread(_enumerate, session)
        except Exception as exc:
            # One bad poll must not end detection for the rest of the session.
            logger.warning("Volume enumeration failed: {}", exc)
            await asyncio.sleep(2.0)
            continue
        for uuid, info in current.items():
            # A volume remounted elsewhere (or renamed) keeps its UUID but not its path.
            if uuid not in known or known[uuid]["mount_point"] != info["mount_point"]:
                await on_change("appeared", info)
        for uuid in list(known):
            if uuid not in current:
                await on_change("disappeared", {"volume_uuid": uuid})
        known = current
        await asyncio.sleep(2.0)
