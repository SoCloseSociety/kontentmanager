#!/usr/bin/env bash
# Invoked by launchd on every volume mount (StartOnMount). Opens KontentManager only when a
# removable, non-system volume is present, so system volumes and disk images never trigger it.
# The app is single-instance; re-opening just focuses the existing window.
set -euo pipefail

APP_NAME="KontentManager"

# Look for at least one mounted volume that is not the boot disk. diskutil flags removable media.
should_open=false
for vol in /Volumes/*; do
  [ -d "$vol" ] || continue
  name="$(basename "$vol")"
  case "$name" in
    "Macintosh HD"|"com.apple."*|"Recovery"|"Preboot") continue ;;
  esac
  # diskutil knows neither network shares nor a path that vanished: both are skipped here.
  info="$(diskutil info "$vol" 2>/dev/null)" || continue
  if grep -qE 'Protocol: +Disk Image|Device Location: +Internal' <<<"$info" &&
    ! grep -qE 'Removable Media: +Removable|Protocol: +Secure Digital' <<<"$info"; then
    continue
  fi
  should_open=true
  break
done

if [ "$should_open" = true ]; then
  open -a "$APP_NAME" 2>/dev/null || true
fi
