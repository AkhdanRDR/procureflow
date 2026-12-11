#!/usr/bin/env bash
# Usage: bash scripts/clean_clone_check.sh <repo-url> [branch]
set -euo pipefail

REPO_URL="${1:?usage: clean_clone_check.sh <https://github.com/AkhdanRDR/procureflow.git> [branch]}"
BRANCH="${2:-main}"
TMP="$(mktemp -d)"
trap 'echo "Folder uji: $TMP"' EXIT

git clone --branch "$BRANCH" "$REPO_URL" "$TMP/procureflow"
cd "$TMP/procureflow"

[ -f .env.example ] || { echo "FAIL: .env.example not allow in repo"; exit 1; }
[ -f seed/demo_seed.json ] || { echo "FAIL: seed/demo_seed.json not allow in repo"; exit 1; }
cp .env.example .env

python -m venv .venv
# shellcheck disable=SC1091
source .venv/Scripts/activate 2>/dev/null || source .venv/bin/activate

python -m pip install --quiet -r agent-service/requirements.txt -r scripts/requirements.txt
python scripts/validate_contracts.py
pytest agent-service/tests -q

echo "CLEAN CLONE OK"
