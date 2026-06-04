#!/usr/bin/env bash
# Build a lightweight KontentManager.app launcher that runs the local install (venv + built
# frontend) in production mode and opens the pywebview window. Double-clickable, dock-able.
#
# Unlike the pyinstaller build, this is not a self-contained distributable: it points at this repo
# and its .venv on THIS machine. It is the reliable "put it on my dock" path. For a portable bundle,
# use scripts/build_macos.sh.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VENV_PY="$REPO_ROOT/.venv/bin/python"
DIST="$REPO_ROOT/frontend/dist"
APP="${1:-$REPO_ROOT/dist/KontentManager.app}"

if [ ! -x "$VENV_PY" ]; then
  echo ">> Missing venv at $VENV_PY. Run scripts/dev.sh once first." >&2
  exit 1
fi
if [ ! -d "$DIST" ]; then
  echo ">> Building frontend (frontend/dist missing)"
  (cd "$REPO_ROOT/frontend" && npm run build)
fi

rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS"

cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>KontentManager</string>
  <key>CFBundleDisplayName</key><string>KontentManager</string>
  <key>CFBundleIdentifier</key><string>com.soclose.kontentmanager.launcher</string>
  <key>CFBundleVersion</key><string>0.1.0</string>
  <key>CFBundleShortVersionString</key><string>0.1.0</string>
  <key>CFBundleExecutable</key><string>KontentManager</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>NSRemovableVolumesUsageDescription</key>
  <string>KontentManager scanne les cartes pour identifier et importer les rushes.</string>
</dict>
</plist>
PLIST

cat > "$APP/Contents/MacOS/KontentManager" <<LAUNCH
#!/bin/bash
# Production launch: serves the built frontend and opens the window (no Vite, no KM_DEV).
# Output is captured so a launch failure from Finder/Dock (no terminal) is diagnosable.
exec >> "\$HOME/Library/Logs/KontentManager/launcher.log" 2>&1
echo "=== launch \$(date) ==="
cd "$REPO_ROOT/backend"
exec "$VENV_PY" -m app.main
LAUNCH
chmod +x "$APP/Contents/MacOS/KontentManager"

# Ad-hoc sign so Gatekeeper lets it run locally.
codesign --force -s - "$APP" 2>/dev/null || true

echo ">> Launcher built: $APP"
echo "   Glisse-le dans le Dock ou dans /Applications (cp -R)."
