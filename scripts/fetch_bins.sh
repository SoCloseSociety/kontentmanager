#!/usr/bin/env bash
# Download static macOS binaries for ffmpeg and ffprobe into backend/bundled_bins/.
# Intentionally uses curl directly so the user sees exactly what is fetched. Nothing else in the app
# goes to the network; see .claude/context/constraints.md.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BIN_DIR="$REPO_ROOT/backend/bundled_bins"
mkdir -p "$BIN_DIR"

FFMPEG_URL="${FFMPEG_URL:-https://evermeet.cx/ffmpeg/getrelease/ffmpeg/zip}"
FFPROBE_URL="${FFPROBE_URL:-https://evermeet.cx/ffmpeg/getrelease/ffprobe/zip}"
EXIFTOOL_URL="${EXIFTOOL_URL:-https://exiftool.org/ExifTool-13.00.dmg}"

fetch() {
  local name="$1" url="$2"
  echo ">> Fetching $name from $url"
  curl -L --fail --progress-bar "$url" -o "$BIN_DIR/$name.zip"
  unzip -o "$BIN_DIR/$name.zip" -d "$BIN_DIR" >/dev/null
  rm -f "$BIN_DIR/$name.zip"
  chmod +x "$BIN_DIR/$name"
  echo "   -> $BIN_DIR/$name"
}

# URLs can be overridden via the FFMPEG_URL / FFPROBE_URL env vars.
fetch ffmpeg "$FFMPEG_URL"
fetch ffprobe "$FFPROBE_URL"

echo ">> exiftool"
echo "   Manual step: download $EXIFTOOL_URL, mount the DMG,"
echo "   copy the 'ExifTool' app contents to $BIN_DIR/exiftool,"
echo "   then chmod +x $BIN_DIR/exiftool/exiftool."
echo ""
echo "Done."
