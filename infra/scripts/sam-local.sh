#!/usr/bin/env bash
# Build the Lambda bundles and serve the HTTP API locally with SAM CLI (Docker), against DynamoDB Local.
# Local only: nothing here creates or deploys AWS resources.
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT=$(cd .. && pwd)
set -a; . "$ROOT/.env"; set +a
# DDB_PORT (default 8000) must match the port scripts/dynamodb-local.sh publishes; the Lambda containers reach it via the host.
python3 - "$COORDINATOR_KEY" "${DDB_PORT:-8000}" <<'PY'
import json, sys
env = json.load(open('local/env.example.json'))
for fn in env.values():
    if fn['COORDINATOR_KEY']: fn['COORDINATOR_KEY'] = sys.argv[1]
    fn['DYNAMODB_ENDPOINT'] = fn['DYNAMODB_ENDPOINT'].rsplit(':', 1)[0] + ':' + sys.argv[2]
json.dump(env, open('local/env.json', 'w'), indent=2)   # git-ignored
PY
(cd "$ROOT" && bash scripts/dynamodb-local.sh up)
(cd "$ROOT" && npm run bundle -w backend) && sam build -t template.yaml
sam local start-api -t .aws-sam/build/template.yaml --env-vars local/env.json --port "${API_PORT:-${PORT:-3000}}" --warm-containers EAGER
