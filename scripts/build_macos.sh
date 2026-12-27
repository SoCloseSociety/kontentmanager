#!/usr/bin/env bash
# Build a KontentManager.app bundle via pyinstaller.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

DIST="${KM_DIST_DIR:-dist-app}"
WORK="${KM_WORK_DIR:-build-app}"

# Always rebuilt: reusing an existing dist/ silently ships yesterday's UI with today's backend.
echo ">> Building frontend"
(cd frontend && npm ci && npm run build)

# Bundled binaries make the .app portable to a machine without Homebrew. If absent, the build still works on
# THIS machine: app/core/binaries.py resolves ffmpeg/exiftool from /opt/homebrew at runtime.
if [ ! -x backend/bundled_bins/ffmpeg ]; then
  echo ">> Note: backend/bundled_bins/ffmpeg absent. App will use system ffmpeg (run scripts/fetch_bins.sh for a portable build)."
fi
if [ ! -x backend/bundled_bins/exiftool/exiftool ]; then
  echo ">> Note: backend/bundled_bins/exiftool absent. App will use system exiftool."
fi

# Prefer 3.12 (declared target) but accept any modern python3 so the build works on machines that
# only ship a newer interpreter.
PYBIN="$(command -v python3.12 || command -v python3.13 || command -v python3)"
if [ -z "$PYBIN" ]; then
  echo ">> No python3 found" >&2
  exit 1
fi
if [ ! -d .venv ]; then
  "$PYBIN" -m venv .venv
fi
# A venv made by uv ships without pip.
.venv/bin/python -m pip --version >/dev/null 2>&1 || .venv/bin/python -m ensurepip >/dev/null
.venv/bin/python -m pip install -q -e ".[dev]"

rm -rf "$DIST/KontentManager" "$DIST/KontentManager.app" "$WORK/KontentManager"

echo ">> Running pyinstaller"
.venv/bin/python -m PyInstaller packaging/KontentManager.spec --noconfirm --distpath "$DIST" --workpath "$WORK"

APP="$DIST/KontentManager.app"
if [ ! -d "$APP" ]; then
  echo ">> pyinstaller did not produce $APP" >&2
  exit 1
fi

echo ">> Ad-hoc signing"
codesign --force --deep -s - "$APP"

echo ">> Packaging DMG"
DMG="$DIST/KontentManager.dmg"
STAGING="$DIST/dmg-staging"
rm -rf "$STAGING" "$DMG"
mkdir -p "$STAGING"
cp -R "$APP" "$STAGING/"
ln -s /Applications "$STAGING/Applications"
hdiutil create -volname "KontentManager" -srcfolder "$STAGING" -ov -format UDZO "$DMG"
rm -rf "$STAGING"

echo ">> Build complete:"
echo "   App: $APP"
echo "   DMG: $DMG  (drag KontentManager into Applications)"
