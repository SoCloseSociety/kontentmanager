"""Resolve external CLI tools (ffmpeg, ffprobe, exiftool) by absolute path.

A .app launched from Finder has a minimal PATH (no /opt/homebrew/bin), so calling tools by bare name
fails in the packaged build even though they work in a terminal. Resolution order:
  1. bundled at backend/bundled_bins/<name> (self-contained build)
  2. Homebrew / common install locations
  3. the bare name, letting PATH resolve it (dev shells)
"""

from __future__ import annotations

import shutil
from pathlib import Path

_REPO_ROOT = Path(__file__).resolve().parents[2]
_BUNDLED = _REPO_ROOT / "backend" / "bundled_bins"
_COMMON_DIRS = ("/opt/homebrew/bin", "/usr/local/bin", "/usr/bin")


def resolve(name: str) -> str:
    bundled = _BUNDLED / name
    if bundled.exists():
        return str(bundled)
    for d in _COMMON_DIRS:
        candidate = Path(d) / name
        if candidate.exists():
            return str(candidate)
    found = shutil.which(name)
    return found or name
