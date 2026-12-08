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
{"projectId":"prj_ep3EhSSTgS0GZsV4eDWDOekoxR5V","orgId":"team_G5OW1F4Rk6YoLhidqA5p5RtR"}
JSON

TOKEN_FILE="${VERCEL_TOKEN_FILE:-/home/sandbox/.vault/vercel-access-token-newest-bartika-account-f636e0/password}"
cd "$TARGET"
VERCEL_TOKEN="$(cat "$TOKEN_FILE")" npx --yes vercel@latest deploy --prod --yes
