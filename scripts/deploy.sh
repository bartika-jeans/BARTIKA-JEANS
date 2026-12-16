#!/bin/bash
# Deploy the current commit to production, but only if the gate passes.
#
# The deploy is made from a clean `git archive` export of HEAD rather than from the working tree,
# because Vercel's git auto-deploy is off for this project.
set -eu
cd "$(dirname "$0")/.." || exit 1

bash scripts/gate.sh

TARGET="${DEPLOY_DIR:-/tmp/bartika-deploy-$(date +%Y%m%d-%H%M%S)}"
mkdir -p "$TARGET"
git archive HEAD | tar -x -C "$TARGET"
mkdir -p "$TARGET/.vercel"
cat > "$TARGET/.vercel/project.json" <<'JSON'
{"projectId":"prj_nBvRSPhO2l7n8rEeQGWxNeRgmtSe","orgId":"team_mFyElitvwnJxvPpFGvIOqdin"}
JSON

# Prefer a token supplied by the caller. A token file is supported for local workflows,
# but do not hard-code a machine-specific credential path into the repository.
if [ -z "${VERCEL_TOKEN:-}" ]; then
  TOKEN_FILE="${VERCEL_TOKEN_FILE:-}"
  if [ -z "$TOKEN_FILE" ] || [ ! -f "$TOKEN_FILE" ]; then
    echo "Set VERCEL_TOKEN or VERCEL_TOKEN_FILE for the BARTIKA JEANS Vercel team." >&2
    exit 1
  fi
  VERCEL_TOKEN="$(cat "$TOKEN_FILE")"
fi

cd "$TARGET"
VERCEL_TOKEN="$VERCEL_TOKEN" npx --yes vercel@latest deploy --prod --yes
