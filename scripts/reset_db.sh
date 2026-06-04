#!/usr/bin/env bash
# Destructive helper for dev only. Removes the local SQLite DB so the app recreates it empty.
set -euo pipefail

DB_PATH="$HOME/Library/Application Support/KontentManager/db.sqlite"

if [ ! -f "$DB_PATH" ]; then
  echo "No DB at $DB_PATH. Nothing to do."
  exit 0
fi

read -r -p "About to delete $DB_PATH. Confirm with 'yes': " confirm
if [ "$confirm" != "yes" ]; then
  echo "Aborted."
  exit 1
fi

rm -f "$DB_PATH" "$DB_PATH-wal" "$DB_PATH-shm"
echo "DB removed. Next launch will recreate it."
