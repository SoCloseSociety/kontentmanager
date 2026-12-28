"""Offload destinations: the internal default library plus any writable mounted volume.

Mac internal storage is small, so the common workflow is to push a card straight onto an external
drive. This enumerates the candidate targets with free space so the UI can let the user choose one
per ingestion.
"""

from __future__ import annotations

import os
import shutil
from dataclasses import asdict, dataclass
from pathlib import Path

from app.core import config as config_mod
from app.services.disk_watcher import disk_watcher
from app.services.library_places import volume_label

_BOOT_TOKENS = ("Macintosh HD", "com.apple.")


@dataclass(slots=True)
class Destination:
    path: str
    label: str
    kind: str  # "internal" | "external"
    free_bytes: int | None
    total_bytes: int | None
    writable: bool
    volume_uuid: str | None = None
    is_backup_target: bool = False
    # Already holds rushes put there by the app: storage, not a card waiting to be offloaded.
    has_library: bool = False


def _usage(path: Path) -> tuple[int | None, int | None]:
    try:
        u = shutil.disk_usage(path)
        return u.free, u.total
    except OSError:
        return None, None


def list_destinations(backup_volume_uuid: str | None = None) -> list[dict[str, object]]:
    # Map mount point -> volume_uuid from the disk watcher so an external destination can be
    # recognised as a project's registered backup drive.
    uuid_by_mount = {
        c.get("mount_point"): c.get("volume_uuid")
        for c in disk_watcher.snapshot()
        if c.get("mount_point")
    }
    out: list[Destination] = []
    seen: set[str] = set()

    library = Path(config_mod.load().library_root)
    free, total = _usage(library)
    # The default library may itself have been moved to a removable disk in Settings.
    library_disk = volume_label(library)
    library_uuid = uuid_by_mount.get(f"/Volumes/{library_disk}") if library_disk else None
    out.append(
        Destination(
            path=str(library),
            label=library_disk or "Ce Mac",
            kind="external" if library_disk else "internal",
            free_bytes=free,
            total_bytes=total,
            writable=os.access(library.parent if not library.exists() else library, os.W_OK),
            has_library=library.is_dir(),
            volume_uuid=library_uuid,
            is_backup_target=bool(backup_volume_uuid and library_uuid == backup_volume_uuid),
        )
    )
    seen.add(f"/Volumes/{library_disk}" if library_disk else str(library))

    volumes = Path("/Volumes")
    if volumes.is_dir():
        for vol in sorted(volumes.iterdir()):
            try:
                if not vol.is_dir() or str(vol) in seen:
                    continue
            except OSError:
                continue
            if any(token in vol.name for token in _BOOT_TOKENS):
                continue
            free, total = _usage(vol)
            # A KontentManager subfolder keeps the external drive tidy and predictable.
            target = vol / "KontentManager"
            vol_uuid = uuid_by_mount.get(str(vol))
            out.append(
                Destination(
                    path=str(target),
                    label=vol.name,
                    kind="external",
                    free_bytes=free,
                    total_bytes=total,
                    writable=os.access(vol, os.W_OK),
                    volume_uuid=vol_uuid,
                    is_backup_target=bool(backup_volume_uuid and vol_uuid == backup_volume_uuid),
                    has_library=target.is_dir(),
                )
            )
            seen.add(str(vol))

    return [asdict(d) for d in out]
