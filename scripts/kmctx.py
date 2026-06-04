#!/usr/bin/env python3
"""kmctx: small context helper for Claude Code sessions.

Commands:
  stats           Print a short summary of the repo state (LOC, last decisions, todos).
  regen-patterns  Rewrite .claude/patterns/ stubs from the codebase (non-destructive to custom edits).
  briefing        Emit a markdown digest to paste at the start of a Claude Code session.

All operations are local and read-only by default. Nothing goes to the network.
"""

from __future__ import annotations

import argparse
import datetime as dt
import subprocess
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]


def _count_lines(root: Path, suffixes: tuple[str, ...]) -> int:
    total = 0
    for p in root.rglob("*"):
        if p.is_file() and p.suffix in suffixes and "node_modules" not in p.parts and ".venv" not in p.parts:
            try:
                total += sum(1 for _ in p.open(encoding="utf-8", errors="ignore"))
            except OSError:
                continue
    return total


def _read_head(p: Path, n: int = 80) -> str:
    if not p.exists():
        return f"(missing: {p})"
    lines = p.read_text(encoding="utf-8").splitlines()[:n]
    return "\n".join(lines)


def _git_sha() -> str:
    try:
        out = subprocess.run(
            ["git", "rev-parse", "--short", "HEAD"],
            cwd=REPO,
            capture_output=True,
            text=True,
            check=False,
        )
        return out.stdout.strip() or "no-git"
    except FileNotFoundError:
        return "no-git"


def cmd_stats() -> int:
    py = _count_lines(REPO / "backend", (".py",))
    ts = _count_lines(REPO / "frontend" / "src", (".ts", ".tsx"))
    adrs = sorted((REPO / ".claude" / "decisions").glob("[0-9]*.md"))
    todo = REPO / "tasks" / "todo.md"

    print(f"KontentManager repo stats ({dt.datetime.now().isoformat(timespec='seconds')})")
    print(f"  git sha    : {_git_sha()}")
    print(f"  backend LOC: {py}")
    print(f"  frontend LOC: {ts}")
    print(f"  ADRs       : {len(adrs)}")
    for adr in adrs[-5:]:
        print(f"    - {adr.name}")
    if todo.exists():
        pending = sum(1 for line in todo.read_text().splitlines() if line.startswith("- [ ]"))
        done = sum(1 for line in todo.read_text().splitlines() if line.startswith("- [x]"))
        print(f"  todos      : {done} done / {pending} pending")
    return 0


def cmd_regen_patterns() -> int:
    print("regen-patterns is a placeholder. Implement in Phase 15 once services stabilize.")
    return 0


def cmd_briefing() -> int:
    print("# KontentManager session briefing")
    print()
    print(f"Generated {dt.datetime.now().isoformat(timespec='seconds')} at git {_git_sha()}")
    print()
    print("## Mission")
    print(_read_head(REPO / ".claude" / "context" / "product-vision.md", n=20))
    print()
    print("## Contraintes")
    print(_read_head(REPO / ".claude" / "context" / "constraints.md", n=40))
    print()
    print("## Current sprint")
    print(_read_head(REPO / "tasks" / "todo.md", n=40))
    print()
    print("## Derniers pièges")
    print(_read_head(REPO / "tasks" / "lessons.md", n=40))
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="kmctx: Claude Code context helper")
    sub = parser.add_subparsers(dest="cmd", required=True)
    sub.add_parser("stats")
    sub.add_parser("regen-patterns")
    sub.add_parser("briefing")
    args = parser.parse_args()

    if args.cmd == "stats":
        return cmd_stats()
    if args.cmd == "regen-patterns":
        return cmd_regen_patterns()
    if args.cmd == "briefing":
        return cmd_briefing()
    return 1


if __name__ == "__main__":
    sys.exit(main())
