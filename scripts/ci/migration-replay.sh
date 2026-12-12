#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
# Replay pending migrations from the init baseline through the latest file,
# then compare the migrated schema with a fresh init + migrate database.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PGHOST="${POSTGRES_HOST:-localhost}"
PGPORT="${POSTGRES_PORT:-5432}"
PGUSER="${POSTGRES_USER:-nova_app}"
export PGPASSWORD="${POSTGRES_PASSWORD:?POSTGRES_PASSWORD is required}"
SOURCE_DB="${POSTGRES_DB:-nova}"

psql_db() {
  local db="$1"
  shift
  psql -v ON_ERROR_STOP=1 -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -d "$db" "$@"
}

inventory() {
  local db="$1"
  psql_db "$db" -At -c "
    SELECT table_name || '.' || column_name || ':' || data_type
    FROM information_schema.columns
    WHERE table_schema = 'public'
    ORDER BY table_name, column_name;
  "
}

echo "[migration-replay] recorded baseline"
psql_db "$SOURCE_DB" -At -c "SELECT version FROM schema_migrations WHERE version = 'v00.01.00'" | grep -q 'v00.01.00'

echo "[migration-replay] replaying migrate.js against ${SOURCE_DB}"
POSTGRES_DB="$SOURCE_DB" node "$ROOT/packages/nova-engine/dist/migrate.js"

REPLAY_DB="nova_replay"
psql_db postgres -c "DROP DATABASE IF EXISTS ${REPLAY_DB}"
psql_db postgres -c "CREATE DATABASE ${REPLAY_DB}"

echo "[migration-replay] bootstrapping ${REPLAY_DB} from the init baseline"
POSTGRES_DB="$REPLAY_DB" bash "$ROOT/scripts/ci/postgres-bootstrap.sh"
POSTGRES_DB="$REPLAY_DB" node "$ROOT/packages/nova-engine/dist/migrate.js"

latest="$(psql_db "$REPLAY_DB" -At -c "SELECT version FROM schema_migrations ORDER BY version DESC LIMIT 1")"
expected="${DB_SCHEMA_VERSION:-v00.01.52}"
if [ "$latest" != "$expected" ]; then
  echo "[migration-replay] expected latest ${expected}, got ${latest}" >&2
  exit 1
fi

echo "[migration-replay] comparing schema inventory"
if ! diff -u <(inventory "$SOURCE_DB") <(inventory "$REPLAY_DB"); then
  echo "[migration-replay] schema drift between migrated databases" >&2
  exit 1
fi

# Fresh init already contains the current schema. Applying init and then
# migrations must land on the same column inventory as init alone plus the
# objects migrations add on top of a database that recorded the init baseline.
INIT_DB="nova_init_schema"
psql_db postgres -c "DROP DATABASE IF EXISTS ${INIT_DB}"
psql_db postgres -c "CREATE DATABASE ${INIT_DB}"
POSTGRES_DB="$INIT_DB" bash "$ROOT/scripts/ci/postgres-bootstrap.sh"
POSTGRES_DB="$INIT_DB" node "$ROOT/packages/nova-engine/dist/migrate.js"

if ! diff -u <(inventory "$INIT_DB") <(inventory "$REPLAY_DB"); then
  echo "[migration-replay] schema drift against init.sql baseline" >&2
  exit 1
fi

echo "[migration-replay] replay and schema-drift check passed"
