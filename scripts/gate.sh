#!/bin/bash
# The gate every change must pass before it can be deployed.
#
# GitHub Actions is disabled for this GitHub account ("Actions has been disabled for this user"),
# so there is no server-side CI. This script is the gate instead: scripts/deploy.sh runs it first
# and refuses to deploy when it fails, so a change that breaks a pinned behaviour cannot ship.
set -u
cd "$(dirname "$0")/.." || exit 1
fail=0

run() {
  local name="$1"
  shift
  echo "== $name"
  if "$@"; then
    echo "   PASS  $name"
  else
    echo "   FAIL  $name"
    fail=1
  fi
}

run "offline POS parity" node scripts/sync-offline-pos.mjs --check
run "typecheck" npx tsc --noEmit
run "unit and regression tests" npx vitest run
# The Windows app is the till: its main process and its smoke checks are pinned here too, so a
# change that breaks the desktop shell cannot ship with a green gate.
run "windows desktop smoke" bash -c 'cd desktop/windows && npm run check --silent'

if [ "$fail" -ne 0 ]; then
  echo "GATE FAILED - do not deploy"
  exit 1
fi
echo "GATE PASSED"
