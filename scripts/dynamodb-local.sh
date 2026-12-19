#!/usr/bin/env bash
# Start/stop DynamoDB Local (pinned image, in-memory, port 8000). Local only; touches no AWS account.
set -euo pipefail
NAME=warmroute-ddb
IMAGE=amazon/dynamodb-local:3.3.2
PORT="${DDB_PORT:-8000}"
case "${1:-up}" in
  up)
    if docker ps --format '{{.Names}}' | grep -qx "$NAME"; then echo "$NAME already running"; exit 0; fi
    docker rm -f "$NAME" >/dev/null 2>&1 || true
    docker run -d --name "$NAME" -p "127.0.0.1:${PORT}:8000" "$IMAGE" -jar DynamoDBLocal.jar -sharedDb -inMemory >/dev/null
    for _ in $(seq 1 30); do
      code=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:${PORT}/" || true)
      [ "$code" != "000" ] && { echo "DynamoDB Local up on :${PORT}"; exit 0; }
      sleep 1
    done
    echo "DynamoDB Local did not start" >&2; exit 1 ;;
  down) docker rm -f "$NAME" >/dev/null 2>&1 && echo "stopped $NAME" || echo "$NAME not running" ;;
  *) echo "usage: $0 up|down" >&2; exit 2 ;;
esac
