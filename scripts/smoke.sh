#!/usr/bin/env bash
# Post-deploy smoke test:  ./scripts/smoke.sh https://api.example.com
set -euo pipefail
API="${1:?usage: smoke.sh <core api base url>}"
echo "health:   $(curl -fsS "$API/healthz")"
SESSION=$(curl -fsS -X POST "$API/api/workspaces")
TOKEN=$(echo "$SESSION" | python3 -c 'import sys,json;print(json.load(sys.stdin)["token"])')
echo "workspace created"
curl -fsS -H "Authorization: Bearer $TOKEN" "$API/api/overview" >/dev/null && echo "overview: ok"
echo "SMOKE OK"
