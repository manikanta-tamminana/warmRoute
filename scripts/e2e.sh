#!/usr/bin/env bash
# Browser end-to-end suite: starts DynamoDB Local, resets the local table with SEED DATA, starts the API and
# the Vite dev server, runs the Playwright-based tests, then stops only what this script started.
# Needs Google Chrome (macOS default path) or CHROME_PATH pointing to a Chromium-based browser.
set -uo pipefail
cd "$(dirname "$0")/.."
LOGDIR="${E2E_LOG_DIR:-.local/e2e-logs}"; mkdir -p "$LOGDIR"
bash scripts/dynamodb-local.sh up || exit 1
npm run reset >"$LOGDIR/seed.log" 2>&1 || { echo "seed failed (see $LOGDIR/seed.log)"; exit 1; }
npm run start -w backend >"$LOGDIR/api.log" 2>&1 & API=$!
npm run dev -w frontend >"$LOGDIR/frontend.log" 2>&1 & FE=$!
cleanup() { kill $API $FE 2>/dev/null; pkill -P $API 2>/dev/null; pkill -P $FE 2>/dev/null; wait 2>/dev/null; }
trap cleanup EXIT
for i in $(seq 1 40); do curl -sf localhost:5173/v1/health >/dev/null && break; sleep 1; done
curl -sf localhost:5173/v1/health >/dev/null || { echo "stack did not start"; exit 1; }
npm run test:e2e -w tests -- "$@"
code=$?
# The API log must never contain secrets (checked after the run).
if grep -q -F "$(grep '^COORDINATOR_KEY=' .env | cut -d= -f2-)" "$LOGDIR/api.log"; then echo "FAIL: coordinator key found in API log"; code=1; fi
exit $code
