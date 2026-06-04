"""Async SQLAlchemy engine + session factory. WAL pragmas set at connect time.

The engine is built lazily on first use rather than at import time. Binding it at import
would freeze the DB path to whatever HOME resolved to when this module was first imported,
which makes test isolation impossible (tests override HOME to a tmp dir) and would route
test writes into the real user database. `reset_engine()` lets tests rebuild against the
freshly-overridden path.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

from sqlalchemy import event
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app.core import paths
from app.db.models import Base


def _apply_pragmas(dbapi_conn: Any, _: Any) -> None:
    cur = dbapi_conn.cursor()
    cur.execute("PRAGMA journal_mode=WAL")
    cur.execute("PRAGMA synchronous=NORMAL")
    cur.execute("PRAGMA foreign_keys=ON")
    cur.execute("PRAGMA temp_store=MEMORY")
    cur.close()


_engine: AsyncEngine | None = None
_sessionmaker: async_sessionmaker[AsyncSession] | None = None


def _build() -> None:
    global _engine, _sessionmaker
    url = f"sqlite+aiosqlite:///{paths.db_path()}"
    _engine = create_async_engine(url, echo=False, future=True)
    event.listen(_engine.sync_engine, "connect", _apply_pragmas)
    _sessionmaker = async_sessionmaker(_engine, expire_on_commit=False, class_=AsyncSession)


def get_engine() -> AsyncEngine:
    if _engine is None:
        _build()
    assert _engine is not None
    return _engine


def reset_engine() -> None:
    """Drop the cached engine so the next access rebinds to the current db_path(). Tests only."""
    global _engine, _sessionmaker
    _engine = None
    _sessionmaker = None


async def init_db() -> None:
    """Create tables if they don't exist. For dev. Use Alembic for migrations in release."""
    async with get_engine().begin() as conn:
        await conn.run_sync(Base.metadata.create_all)


@asynccontextmanager
async def get_session() -> AsyncIterator[AsyncSession]:
    if _sessionmaker is None:
        _build()
    assert _sessionmaker is not None
    async with _sessionmaker() as session:
        yield session
