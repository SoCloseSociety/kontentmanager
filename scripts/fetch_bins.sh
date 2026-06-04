#!/usr/bin/env bash
# Download static macOS binaries for ffmpeg and exiftool into backend/bundled_bins/.
# Intentionally uses curl directly so the user sees exactly what is fetched. Nothing else in the app
# goes to the network; see .claude/context/constraints.md.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BIN_DIR="$REPO_ROOT/backend/bundled_bins"
mkdir -p "$BIN_DIR"

FFMPEG_URL="${FFMPEG_URL:-https://evermeet.cx/ffmpeg/getrelease/ffmpeg/zip}"
EXIFTOOL_URL="${EXIFTOOL_URL:-https://exiftool.org/ExifTool-13.00.dmg}"

echo ">> Fetching ffmpeg"
echo "   (URL can be overridden via FFMPEG_URL env var)"
curl -L --fail --progress-bar "$FFMPEG_URL" -o "$BIN_DIR/ffmpeg.zip"

cd "$BIN_DIR"
unzip -o ffmpeg.zip >/dev/null
rm -f ffmpeg.zip
chmod +x ffmpeg
echo "   -> $BIN_DIR/ffmpeg"

echo ">> exiftool"
echo "   Manual step: download $EXIFTOOL_URL, mount the DMG,"
echo "   copy the 'ExifTool' app contents to $BIN_DIR/exiftool,"
echo "   then chmod +x $BIN_DIR/exiftool/exiftool."
echo ""
echo "Done."
