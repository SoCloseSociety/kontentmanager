#!/usr/bin/env python3
"""Append a bug resolution entry to .claude/learning/bug-resolutions.md.

Run after each `fix:` commit. Interactive, local, no network.
"""

from __future__ import annotations

import datetime as dt
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
TARGET = REPO / ".claude" / "learning" / "bug-resolutions.md"


def _prompt(question: str) -> str:
    print(f"{question}\n> ", end="", flush=True)
    return sys.stdin.readline().strip()


def main() -> int:
    title = _prompt("Titre court du bug")
    symptom = _prompt("Symptôme observé")
    root_cause = _prompt("Root cause identifiée")
    fix = _prompt("Fix appliqué (fichier:lignes si possible)")
    test = _prompt("Test ajouté qui empêche la régression")
    notes = _prompt("Notes / apprentissage à retenir (optionnel)")

    today = dt.date.today().isoformat()

    text = TARGET.read_text(encoding="utf-8") if TARGET.exists() else ""
    existing = [line for line in text.splitlines() if line.startswith("### ")]
    idx = len(existing) + 1

    entry = f"""
### {today} {idx:03d} {title}

- **Symptôme :** {symptom}
- **Root cause :** {root_cause}
- **Fix :** {fix}
- **Test ajouté :** {test}
- **Notes :** {notes or "n/a"}
"""
    TARGET.write_text(text.rstrip() + "\n" + entry, encoding="utf-8")
    print(f"Entry written to {TARGET}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
