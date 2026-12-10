#!/usr/bin/env bash
# Production: replace the dev role passwords created by schema.sql.   Usage (on the VPS, after first start):
#   CORE_DB_PASSWORD=... AGENT_DB_PASSWORD=... SIM_DB_PASSWORD=... ./scripts/set-db-passwords.sh
set -euo pipefail
: "${CORE_DB_PASSWORD:?}" "${AGENT_DB_PASSWORD:?}" "${SIM_DB_PASSWORD:?}"
docker compose exec -T postgres psql -U postgres -d procureflow -v ON_ERROR_STOP=1 \
  -c "ALTER ROLE core_svc PASSWORD '${CORE_DB_PASSWORD}'" \
  -c "ALTER ROLE agent_svc PASSWORD '${AGENT_DB_PASSWORD}'" \
  -c "ALTER ROLE sim_svc PASSWORD '${SIM_DB_PASSWORD}'"
