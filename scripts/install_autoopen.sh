#!/usr/bin/env bash
# Install (or remove with --uninstall) the LaunchAgent that opens KontentManager when you plug in
# an SD card or external drive. Per-user, no root required, fully local.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SRC_PLIST="$REPO_ROOT/packaging/auto-open/com.soclose.kontentmanager.automount.plist"
WRAPPER="$REPO_ROOT/packaging/auto-open/automount-wrapper.sh"
LABEL="com.soclose.kontentmanager.automount"
DEST="$HOME/Library/LaunchAgents/$LABEL.plist"

if [ "${1:-}" = "--uninstall" ]; then
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || launchctl unload "$DEST" 2>/dev/null || true
  rm -f "$DEST"
  echo ">> Auto-open removed."
  exit 0
fi

chmod +x "$WRAPPER"
mkdir -p "$HOME/Library/LaunchAgents"
# Inject the absolute wrapper path into the plist placeholder.
sed "s#__WRAPPER__#$WRAPPER#g" "$SRC_PLIST" > "$DEST"

launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$DEST"

echo ">> Auto-open installed. Plug a card/drive to open KontentManager automatically."
echo "   Uninstall: scripts/install_autoopen.sh --uninstall"
echo "   Note: the app must be installed (e.g. dragged from the DMG to /Applications) for 'open -a' to find it."
