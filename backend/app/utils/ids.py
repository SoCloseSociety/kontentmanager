"""Small helpers for ULID-like IDs and slugs. No external deps."""

from __future__ import annotations

import re
import secrets
import time
import unicodedata


def new_id(prefix: str = "") -> str:
    """Time-sortable opaque id. 48-bit timestamp + 80-bit random, base36."""
    ts = int(time.time() * 1000)
    rand = secrets.token_hex(10)
    core = f"{ts:x}{rand}"
    return f"{prefix}{core}" if prefix else core


def slugify(name: str, max_length: int = 64) -> str:
    """Accent-folded kebab case. 'Sunset Villa' -> 'sunset-villa'."""
    normalized = unicodedata.normalize("NFKD", name)
    ascii_ = normalized.encode("ascii", "ignore").decode("ascii")
    lowered = ascii_.lower()
    kebab = re.sub(r"[^a-z0-9]+", "-", lowered).strip("-")
    return kebab[:max_length] or "project"
