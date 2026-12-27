# PyInstaller spec for KontentManager.app
#
# Build:  cd /path/to/repo && pyinstaller packaging/KontentManager.spec
#
# Assumes:
#   - frontend/dist exists (run `npm run build` first)
# Optional: backend/bundled_bins/ (scripts/fetch_bins.sh) for a build that runs on a Mac without
# Homebrew. Without it the app uses the system ffmpeg / exiftool.
#
# Signs ad-hoc locally; not notarized.

# pyinstaller reads this as Python. Do not import FastAPI here, only filesystem plumbing.

import re
from pathlib import Path

REPO = Path(".").resolve()
VERSION = re.search(r'^version = "(.+)"', (REPO / "pyproject.toml").read_text(), re.M).group(1)

block_cipher = None

hidden = [
    "uvicorn.lifespan.on",
    "uvicorn.lifespan.off",
    "uvicorn.loops.auto",
    "uvicorn.protocols.http.auto",
    "uvicorn.protocols.websockets.auto",
    "aiosqlite",
    "xxhash",
    "rawpy",
    "pillow_heif",
]

datas = [
    (str(REPO / "frontend" / "dist"), "frontend/dist"),
]
_bins = REPO / "backend" / "bundled_bins"
if _bins.is_dir() and any(_bins.iterdir()):
    datas.append((str(_bins), "backend/bundled_bins"))

a = Analysis(
    [str(REPO / "backend" / "app" / "main.py")],
    pathex=[str(REPO / "backend")],
    binaries=[],
    datas=datas,
    hiddenimports=hidden,
    hookspath=[],
    runtime_hooks=[],
    excludes=["tkinter", "IPython", "matplotlib"],
    win_no_prefer_redirects=False,
    win_private_assemblies=False,
    cipher=block_cipher,
    noarchive=False,
)
pyz = PYZ(a.pure, a.zipped_data, cipher=block_cipher)
exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="KontentManager",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    console=False,
)
coll = COLLECT(
    exe,
    a.binaries,
    a.zipfiles,
    a.datas,
    strip=False,
    upx=False,
    name="KontentManager",
)
_icon = REPO / "packaging" / "AppIcon.icns"
app = BUNDLE(
    coll,
    name="KontentManager.app",
    icon=str(_icon) if _icon.exists() else None,
    bundle_identifier="com.soclose.kontentmanager",
    info_plist={
        "CFBundleShortVersionString": VERSION,
        "CFBundleVersion": VERSION,
        "NSHighResolutionCapable": True,
        "LSApplicationCategoryType": "public.app-category.video",
        "LSMinimumSystemVersion": "13.0",
        "NSRemovableVolumesUsageDescription": "KontentManager scans cards to identify and ingest rushes.",
    },
)
