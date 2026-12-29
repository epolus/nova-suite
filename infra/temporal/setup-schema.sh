#!/bin/sh
# SPDX-License-Identifier: AGPL-3.0-only
# Create or update the Temporal PostgreSQL schemas for the admin-tools image
# version that runs this script. Databases themselves are created by
# temporal-role. setup-schema is safe to repeat on an existing schema.
set -eu

: "${POSTGRES_SEEDS:?POSTGRES_SEEDS is required}"
: "${POSTGRES_USER:?POSTGRES_USER is required}"
: "${SQL_PASSWORD:?SQL_PASSWORD is required}"

DB_PORT="${DB_PORT:-5432}"
HISTORY_DIR="/etc/temporal/schema/postgresql/v12/temporal/versioned"
VISIBILITY_DIR="/etc/temporal/schema/postgresql/v12/visibility/versioned"

echo "Waiting for PostgreSQL at ${POSTGRES_SEEDS}:${DB_PORT}..."
attempt=1
while ! nc -z -w 5 "$POSTGRES_SEEDS" "$DB_PORT"; do
  if [ "$attempt" -ge 30 ]; then
    echo "PostgreSQL did not become available" >&2
    exit 1
  fi
  attempt=$((attempt + 1))
  sleep 2
done

sql_tool() {
  dbname="$1"
  shift
  temporal-sql-tool \
    --plugin postgres12 \
    --ep "$POSTGRES_SEEDS" \
    --port "$DB_PORT" \
    --user "$POSTGRES_USER" \
    --db "$dbname" \
    "$@"
}

setup_db() {
  dbname="$1"
  schema_dir="$2"
  echo "Updating schema for ${dbname}"
  sql_tool "$dbname" setup-schema -v 0.0
  sql_tool "$dbname" update-schema -d "$schema_dir"
}

setup_db temporal "$HISTORY_DIR"
setup_db temporal_visibility "$VISIBILITY_DIR"
echo "Temporal schema setup complete"
