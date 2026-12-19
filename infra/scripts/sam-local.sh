#!/usr/bin/env bash
# Build the Lambda bundles and serve the HTTP API locally with SAM CLI (Docker), against DynamoDB Local.
# Local only: nothing here creates or deploys AWS resources.
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT=$(cd .. && pwd)
set -a; . "$ROOT/.env"; set +a
python3 - "$COORDINATOR_KEY" <<'PY'
import json, sys
env = json.load(open('local/env.example.json'))
for fn in env.values():
    if fn['COORDINATOR_KEY']: fn['COORDINATOR_KEY'] = sys.argv[1]
json.dump(env, open('local/env.json', 'w'), indent=2)   # git-ignored
PY
(cd "$ROOT" && bash scripts/dynamodb-local.sh up)
(cd "$ROOT" && npm run bundle -w backend) && sam build -t template.yaml
sam local start-api -t .aws-sam/build/template.yaml --env-vars local/env.json --port "${PORT:-3000}" --warm-containers EAGER
