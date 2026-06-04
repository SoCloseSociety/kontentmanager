#!/usr/bin/env python3
"""Regenerate .claude/ seed content (idempotent check).

Phase 0 delivers the seed directly in the repo. This script is the fallback used if
someone deletes `.claude/` by accident or wants to verify seed integrity.

It does NOT overwrite files that exist unless `--force` is passed. It only reports
what would be regenerated.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
CLAUDE_DIR = REPO / ".claude"

EXPECTED_FILES = [
    ".claude/CLAUDE.md",
    ".claude/context/product-vision.md",
    ".claude/context/user-profile.md",
    ".claude/context/design-language.md",
    ".claude/context/tech-stack.md",
    ".claude/context/constraints.md",
    ".claude/decisions/TEMPLATE.md",
    ".claude/decisions/001-pywebview-vs-electron.md",
    ".claude/decisions/002-sqlite-wal-vs-postgres.md",
    ".claude/decisions/003-diskarbitration-vs-polling.md",
    ".claude/decisions/004-xxhash-partial-then-full.md",
    ".claude/decisions/005-atomic-copy-protocol.md",
    ".claude/decisions/006-compression-opt-in.md",
    ".claude/patterns/coding-patterns.md",
    ".claude/patterns/ui-patterns.md",
    ".claude/patterns/testing-patterns.md",
    ".claude/patterns/error-handling.md",
    ".claude/learning/user-patterns.md",
    ".claude/learning/bug-resolutions.md",
    ".claude/learning/performance-notes.md",
    ".claude/learning/macos-quirks.md",
    ".claude/learning/camera-profiles.md",
    ".claude/runbooks/add-new-camera-format.md",
    ".claude/runbooks/add-new-file-type.md",
    ".claude/runbooks/debug-ingestion-issue.md",
    ".claude/runbooks/release-build.md",
]


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--force", action="store_true", help="(reserved) overwrite existing files")
    args = parser.parse_args()

    missing: list[str] = []
    for rel in EXPECTED_FILES:
        if not (REPO / rel).exists():
            missing.append(rel)

    if not missing:
        print("Seed integrity OK: all expected files present under .claude/")
        return 0

    print("Missing files:")
    for rel in missing:
        print(f"  - {rel}")
    if args.force:
        print("--force not yet implemented. Restore manually from git history.")
        return 2
    print("\nRun with --force once regenerator is implemented. For now, restore from git.")
    return 1


if __name__ == "__main__":
    sys.exit(main())
