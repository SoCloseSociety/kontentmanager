"""Loguru setup. Only call configure_logger once per process."""

from __future__ import annotations

import sys

from loguru import logger

from app.core import paths


def configure_logger(level: str = "INFO") -> None:
    logger.remove()
    if sys.stderr is not None:  # None in a windowed bundle without a console
        logger.add(
            sys.stderr,
            level=level,
            format="<green>{time:HH:mm:ss}</green> <level>{level:<7}</level> <cyan>{name}</cyan>:<cyan>{line}</cyan> {message}",
        )
    logger.add(
        paths.logs_dir() / "app.log",
        level=level,
        rotation="10 MB",
        retention="14 days",
        compression="zip",
        enqueue=True,
    )


__all__ = ["configure_logger", "logger"]
