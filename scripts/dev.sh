#!/usr/bin/env bash
# Dev orchestrator: Vite on 5173, uvicorn on KM_DEV_PORT (default 8770), pywebview points at Vite.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [ ! -d "$REPO_ROOT/.venv" ]; then
  echo ">> Creating venv (.venv)"
  "$(command -v python3.13 || command -v python3.12 || command -v python3)" -m venv "$REPO_ROOT/.venv"
fi

# shellcheck disable=SC1091
source "$REPO_ROOT/.venv/bin/activate"
python -m pip --version >/dev/null 2>&1 || python -m ensurepip >/dev/null
python -m pip install -q -e "$REPO_ROOT[dev]"

pushd "$REPO_ROOT/frontend" >/dev/null
if [ ! -d node_modules ]; then
  echo ">> Installing frontend deps"
  npm install
fi

echo ">> Starting Vite dev server on http://127.0.0.1:5173"
npm run dev &
VITE_PID=$!
popd >/dev/null

trap 'kill $VITE_PID 2>/dev/null || true' EXIT

echo ">> Starting backend + pywebview window (KM_DEV=1)"
cd "$REPO_ROOT/backend"
KM_DEV=1 python -m app.main
