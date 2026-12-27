<div align="center">

<img src="docs/logo.svg" width="96" height="96" alt="KontentManager" />

# KontentManager

**Simple, fast, local ingestion of your photo / video / audio rushes from SD cards, USB and SSD.**

100% local · no network by default · zero telemetry · macOS

[![CI](https://github.com/soclosesociety/kontentmanager/actions/workflows/ci.yml/badge.svg)](https://github.com/soclosesociety/kontentmanager/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-8B5CF6.svg)](LICENSE)
![Platform](https://img.shields.io/badge/platform-macOS%2013%2B-06B6D4)
![Python](https://img.shields.io/badge/python-3.12%2B-3B82F6)

</div>

---

## Why

Coming back from a shoot, offloading cards is a fragile chore: unverified copies, duplicates,
scattered files, and the fear of losing something. KontentManager does that job cleanly, **without
cloud and without an account**: plug in a drive, browse its contents, choose what to import and to
which project / disk, and let the app copy with **hash verification** and automatic dedup.

> Built for creators juggling multiple cameras and projects who want a fast, readable and safe
> offload -- entirely on their Mac.

## Download

The latest macOS app is on the
[**Releases**](https://github.com/SoCloseSociety/kontentmanager/releases) page (`KontentManager.dmg`).

1. Open the `.dmg`, drag **KontentManager** into Applications.
2. First launch (ad-hoc signed, not notarized): **right-click → Open**.
3. On the first card plug, allow access to **removable volumes**.

> Required for video thumbnails, metadata reading and compression: `brew install ffmpeg exiftool`.
> Browsing and importing work without them.

## Screenshots

**Home** -- where your rushes are, how safe they are, and the next useful thing to do:

![Home](docs/screenshots/01-home.png)

| Import: project, destination, second copy | Project: covers and protection |
|---|---|
| ![Import](docs/screenshots/02-import.png) | ![Project](docs/screenshots/03-project.png) |

## Features

- **Automatic drive detection** (DiskArbitration) -- even a card already inserted at launch.
- **Browse hub** per drive: a **Gallery** view (thumbnails generated on the fly, before import) and a
  **Files** column view (folder/subfolder navigation, Finder-style).
- **Preview before import**: photos, videos (playback + seek), audio -- straight from the card.
- **Targeted or bulk import**: select individual files or whole folders; everything flows through a
  single import bar.
- **Verified atomic copy**: write to `.kmtmp`, compare source and destination hashes, then atomic
  rename. Group rollback keeps a clip and its sidecars together.
- **Imports survive you leaving the page**: live progress, cancel at any time, and an explicit reason
  when a run stops (drive unplugged, destination lost, disk full).
- **Second copy on another disk**: pick a second drive at import time, or complete a project later. It
  is verified against the hash taken at import, resumable, and never puts the first copy at risk.
- **Integrity check**: re-read every file and its copies to catch silent disk damage early.
- **One-click repair**: bring a damaged or missing file back from its verified second copy. The damaged
  version is kept next to it, never deleted.
- **ASC MHL v2 manifest + CSV listing** per project, readable by the official
  [ascmhl](https://github.com/ascmitc/mhl) tool.
- **Free the card safely**: after an import, originals are deleted only on a two-step confirmation,
  and only those whose library copy (and second copy, if you asked for one) is fully re-read.
- **Hash-based deduplication** (never by filename) -- already-imported files are flagged.
- **Readable destination tree**: `Client / Project / YYYY-MM-DD / Device`, internal or external disk
  (exFAT-compatible).
- **Per-project backup drive**: register a hard drive, recognized by UUID and auto-selected when you
  plug it in.
- **Smart project detection** (card → project mapping, scoring on camera / dates / GPS).
- **Hardware recognition**: Sony, Insta360 (`.insv`/`.insp`), DJI + `.SRT` telemetry, GoPro, iPhone,
  FPV.
- **Opt-in H.265 compression** (non-destructive, thermal throttling) with per-device presets,
  progress and cancel. Shooting codecs (ProRes, DNx, BRAW, R3D) are refused.
- **Manual triage**: physically reassign files from one project to another.
- **Home that guides you**: the next useful task first (import, retry, protect, check, free space).
- **Import history**, global search (Cmd K), light and dark themes, end-of-job notifications, and the Mac
  stays awake while it works.
- **Optional cloud** via [rclone](https://rclone.org) (Google Drive / Dropbox / MEGA), **off by
  default**: nothing leaves the machine without an explicit action.

## Privacy

KontentManager is **local-first** by design:

- No outbound network requests by default. The only possible flow is the **opt-in** cloud upload that
  you enable and trigger yourself.
- No telemetry, no analytics, no third-party crash reporting.
- No account, no authentication, no cloud dependency.
- The local server binds strictly to `127.0.0.1` on a random port at startup, and rejects requests
  coming from other web pages open in your browser.
- Your data stays in `~/Library/Application Support/KontentManager/` and your library.

## Stack

| | |
|---|---|
| **Backend** | Python 3.12+, FastAPI, SQLAlchemy 2 (SQLite WAL), pyobjc, xxhash, exiftool, ffmpeg, rawpy, pillow-heif |
| **Frontend** | React 19 + strict TypeScript, Vite, Tailwind v4, TanStack Query, framer-motion |
| **Desktop** | pywebview (native window), packaged as a `.app` via PyInstaller |

The UI is served by the FastAPI backend and shown in a pywebview window: no Electron, a light
footprint.

## Getting started (development)

Requirements: macOS, Python 3.12+ (3.13 supported), Node 20.19+ or 22+, and `ffmpeg` + `exiftool`
(`brew install ffmpeg exiftool`).

```bash
git clone https://github.com/soclosesociety/kontentmanager.git
cd kontentmanager
./scripts/dev.sh        # venv + deps, Vite (5173), backend (8770), pywebview window
```

## Build the app (.app + .dmg)

```bash
./scripts/build_macos.sh
# -> dist-app/KontentManager.app  and  dist-app/KontentManager.dmg
```

Open the `.dmg`, drag **KontentManager** into Applications. Ad-hoc signed (not notarized): on first
launch, right-click → Open. See [packaging/README.md](packaging/README.md) for details and the
auto-open-on-plug LaunchAgent.

## Quality

```bash
.venv/bin/python -m pytest backend/tests -q   # tests
.venv/bin/ruff check backend                  # lint
.venv/bin/mypy backend/app                     # types (strict, 0 errors)
cd frontend && npx tsc --noEmit                # frontend types
npm test                                       # frontend unit tests (from frontend/)
```

## Contributing

Contributions are welcome -- see [CONTRIBUTING.md](CONTRIBUTING.md) and the
[Code of Conduct](CODE_OF_CONDUCT.md).

## License

[MIT](LICENSE) © SoClose Society.
