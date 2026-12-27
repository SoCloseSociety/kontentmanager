"""Naive UTC timestamps. The schema stores naive datetimes, so the tzinfo is dropped on purpose."""

from __future__ import annotations

from datetime import UTC, datetime


def utcnow() -> datetime:
    return datetime.now(UTC).replace(tzinfo=None)
