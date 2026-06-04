"""Single-instance lockfile. Uses fcntl.flock for cooperative exclusion."""

from __future__ import annotations

import atexit
import fcntl
import os
from pathlib import Path

from app.core import paths
from app.core.errors import AnotherInstanceRunningError

_lock_fd: int | None = None


def acquire() -> None:
    """Raise AnotherInstanceRunningError if a sibling is already running."""
    global _lock_fd
    lock_path: Path = paths.lockfile_path()
    fd = os.open(str(lock_path), os.O_RDWR | os.O_CREAT, 0o644)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError as exc:
        os.close(fd)
        raise AnotherInstanceRunningError("Another KontentManager instance already holds the lock.") from exc

    os.ftruncate(fd, 0)
    os.write(fd, str(os.getpid()).encode())
    _lock_fd = fd
    atexit.register(release)


def release() -> None:
    global _lock_fd
    if _lock_fd is None:
        return
    try:
        fcntl.flock(_lock_fd, fcntl.LOCK_UN)
        os.close(_lock_fd)
    except OSError:
        pass
    _lock_fd = None
