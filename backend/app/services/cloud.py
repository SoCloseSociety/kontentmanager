"""Optional cloud upload via rclone. Opt-in, off by default, never automatic.

This is the only part of KontentManager that talks to the network, and it does so only when the user
has flipped `cloud_enabled` on and explicitly triggers an upload. rclone is used as a local bridge:
the user authorises their Google Drive / Dropbox / MEGA / S3 accounts once via `rclone config`
(OAuth in their browser, tokens stored locally by rclone), and we shell out to `rclone copy`. No
provider SDKs, no secrets in the app, no background sync.
"""

from __future__ import annotations

import asyncio
from pathlib import Path

from sqlalchemy import select

from app.core import binaries
from app.core import config as config_mod
from app.core.logger import logger
from app.db.models import IngestedFile, Project
from app.db.session import get_session
from app.services import formats
from app.services.events import bus


def rclone_bin() -> str | None:
    return binaries.find("rclone")


def is_available() -> bool:
    return rclone_bin() is not None


async def list_remotes() -> list[str]:
    """Return configured rclone remotes, e.g. ['gdrive:', 'dropbox:']. Empty if none/unavailable."""
    binary = rclone_bin()
    if binary is None:
        return []
    try:
        proc = await asyncio.create_subprocess_exec(
            binary, "listremotes", stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE
        )
        out, _ = await proc.communicate()
    except OSError:
        return []
    return [line for line in out.decode(errors="ignore").split() if line.endswith(":")]


async def upload_project(project_id: str, remote: str) -> dict[str, object]:
    """Copy a project's files to remote:KontentManager/<project>. Runs rclone per top folder.

    A project's files usually live under one folder (lib/client/project/...), but may span an
    internal and an external root; each distinct project folder is copied and rclone merges them on
    the remote by date/device, deduping identical files.
    """
    if not config_mod.load().cloud_enabled:
        raise RuntimeError("envoi cloud désactivé")
    binary = rclone_bin()
    if binary is None:
        raise RuntimeError("rclone n'est pas installé")
    if not remote.endswith(":"):
        remote = remote + ":"
    # Only a remote the user configured: the value lands on rclone's command line, where an inline
    # definition or a leading dash would be interpreted.
    if remote not in await list_remotes():
        raise ValueError("compte cloud inconnu")

    async with get_session() as s:
        project = await s.get(Project, project_id)
        if project is None:
            raise ValueError("projet introuvable")
        rows = (
            await s.execute(select(IngestedFile.dest_path).where(IngestedFile.project_id == project_id))
        ).all()

    # parents[2] of <root>/<client>/<project>/<date>/<device>/<name> is the project folder.
    folders = sorted({str(Path(p).parents[2]) for (p,) in rows if Path(p).exists()})
    dest = f"{remote}KontentManager/{formats.safe_component(project.name, 'Projet')}"

    await bus.publish("cloud.upload.started", {"project_id": project_id, "remote": remote, "folders": len(folders)})
    errors = 0
    for folder in folders:
        proc = await asyncio.create_subprocess_exec(
            binary, "copy", folder, dest, "--transfers", "4", "--stats-one-line",
            stdout=asyncio.subprocess.DEVNULL,
            stderr=asyncio.subprocess.PIPE,
        )
        _, err = await proc.communicate()
        if proc.returncode != 0:
            errors += 1
            logger.warning("rclone copy failed ({} -> {}): {}", folder, dest, err.decode(errors="ignore")[:300])
    result = {"uploaded_folders": len(folders) - errors, "total_folders": len(folders), "remote": remote, "dest": dest}
    await bus.publish("cloud.upload.completed", {"project_id": project_id, **result})
    return result
