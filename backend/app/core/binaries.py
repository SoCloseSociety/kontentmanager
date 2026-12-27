"""Resolve external CLI tools (ffmpeg, ffprobe, exiftool, rclone) by absolute path.

A .app launched from Finder has a minimal PATH (no /opt/homebrew/bin), so calling tools by bare name
fails in the packaged build even though they work in a terminal. Resolution order:
  1. bundled at backend/bundled_bins/<name> (or <name>/<name>, the layout exiftool ships in)
  2. Homebrew / common install locations
  3. the bare name, letting PATH resolve it (dev shells)
"""

from __future__ import annotations

import os
import shutil
import sys
from pathlib import Path

# Frozen: PyInstaller unpacks data under sys._MEIPASS. Source: this file is backend/app/core/.
_ROOT = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parents[3]))
_BUNDLED = _ROOT / "backend" / "bundled_bins"
_COMMON_DIRS = ("/opt/homebrew/bin", "/usr/local/bin", "/usr/bin")


def _is_executable(path: Path) -> bool:
    return path.is_file() and os.access(path, os.X_OK)


def find(name: str) -> str | None:
    """Absolute path of the tool, or None when it is not installed anywhere we know of."""
    candidates = [_BUNDLED / name, _BUNDLED / name / name, *(Path(d) / name for d in _COMMON_DIRS)]
    for candidate in candidates:
        if _is_executable(candidate):
            return str(candidate)
    return shutil.which(name)


def resolve(name: str) -> str:
    return find(name) or name
