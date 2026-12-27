"""Hold off idle sleep while work is running: a Mac that dozes off mid-offload stops the copy."""

from __future__ import annotations

import os
import subprocess
import sys
from collections.abc import Iterator
from contextlib import contextmanager

_holders = 0
_proc: subprocess.Popen[bytes] | None = None


@contextmanager
def keep_awake() -> Iterator[None]:
    """Nestable. Closing the lid still sleeps: that is an explicit user action."""
    global _holders, _proc
    _holders += 1
    if _holders == 1 and sys.platform == "darwin":
        try:
            # -w ties it to our pid, so a crash never leaves the Mac awake for good.
            _proc = subprocess.Popen(
                ["/usr/bin/caffeinate", "-i", "-w", str(os.getpid())],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
        except OSError:
            _proc = None
    try:
        yield
    finally:
        _holders -= 1
        if _holders == 0 and _proc is not None:
            _proc.terminate()
            _proc.wait()
            _proc = None
