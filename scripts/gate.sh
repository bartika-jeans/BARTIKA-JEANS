#!/bin/bash
# The gate every change must pass before it can be deployed.
#
# GitHub Actions validates pull requests and the main branch. This local gate remains the
# deployment safety net: scripts/deploy.sh runs it before creating a clean export and deploying.
# A deployment is refused if any pinned behaviour or regression test fails.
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
