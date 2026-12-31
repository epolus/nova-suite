#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
# Bootstrap Nova Suite on managed Postgres (RDS, Azure Flexible Server, Cloud SQL).
# Managed servers do not run docker-entrypoint-initdb.d. This script is idempotent
# for roles and skips schema files when schema_migrations already exists.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PGHOST="${POSTGRES_HOST:?POSTGRES_HOST is required}"
PGPORT="${POSTGRES_PORT:-5432}"
PGDATABASE="${POSTGRES_DB:-nova}"
PGUSER="${POSTGRES_USER:?POSTGRES_USER is required}"
export PGPASSWORD="${POSTGRES_PASSWORD:?POSTGRES_PASSWORD is required}"
export PGSSLMODE="${POSTGRES_SSLMODE:-require}"

APP_USER="${POSTGRES_APP_USER:-nova_runtime}"
APP_PASSWORD="${POSTGRES_APP_PASSWORD:-$POSTGRES_PASSWORD}"
TEMPORAL_USER="${TEMPORAL_DB_USER:-temporal}"
TEMPORAL_PASSWORD="${TEMPORAL_DB_PASSWORD:-$POSTGRES_PASSWORD}"
CREATE_TEMPORAL_DBS="${NOVA_BOOTSTRAP_TEMPORAL:-true}"

sql_literal() {
  printf "'%s'" "$(printf '%s' "$1" | sed "s/'/''/g")"
}

psql_app() {
  psql -v ON_ERROR_STOP=1 -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -d "$PGDATABASE" "$@"
}

if ! command -v psql >/dev/null 2>&1; then
  echo "[managed-postgres] psql not found; install postgresql-client" >&2
  exit 1
fi

echo "[managed-postgres] waiting for ${PGHOST}:${PGPORT}/${PGDATABASE}"
ready=0
for _ in $(seq 1 60); do
  if psql_app -c 'SELECT 1' >/dev/null 2>&1; then
    ready=1
    break
  fi
  sleep 2
done
if [ "$ready" -ne 1 ]; then
  echo "[managed-postgres] Postgres did not become available" >&2
  exit 1
fi

APP_USER_LIT=$(sql_literal "$APP_USER")
APP_PASS_LIT=$(sql_literal "$APP_PASSWORD")

echo "[managed-postgres] ensuring runtime role ${APP_USER}"
psql_app <<EOSQL
DO \$\$
DECLARE
  r name := ${APP_USER_LIT};
  p text := ${APP_PASS_LIT};
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
    BEGIN
      EXECUTE format(
        'CREATE ROLE %I LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS',
        r, p
      );
    EXCEPTION
      WHEN insufficient_privilege THEN
        EXECUTE format('CREATE ROLE %I LOGIN PASSWORD %L NOINHERIT', r, p);
    END;
  ELSE
    EXECUTE format('ALTER ROLE %I WITH LOGIN PASSWORD %L NOINHERIT', r, p);
  END IF;
END
\$\$;
EOSQL

schema_ready="$(psql_app -At -c "SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'schema_migrations'")"
if [ "$schema_ready" != "1" ]; then
  echo "[managed-postgres] applying init.sql, rls.sql, grants, and definer setup"
  psql_app -f "$ROOT/infra/postgres/init.sql"
  psql_app -f "$ROOT/infra/postgres/rls.sql"
  psql_app -f "$ROOT/infra/postgres/04-runtime-grants.sql"
else
  echo "[managed-postgres] schema_migrations already present; skipping init.sql"
fi

psql_app -f "$ROOT/infra/postgres/05-managed-definer.sql"

if [ "$CREATE_TEMPORAL_DBS" = "true" ]; then
  echo "[managed-postgres] ensuring Temporal role and databases"
  TEMPORAL_USER_LIT=$(sql_literal "$TEMPORAL_USER")
  TEMPORAL_PASS_LIT=$(sql_literal "$TEMPORAL_PASSWORD")
  psql_app <<EOSQL
DO \$\$
DECLARE
  r name := ${TEMPORAL_USER_LIT};
  p text := ${TEMPORAL_PASS_LIT};
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
    BEGIN
      EXECUTE format(
        'CREATE ROLE %I LOGIN PASSWORD %L NOSUPERUSER CREATEDB NOCREATEROLE NOBYPASSRLS',
        r, p
      );
    EXCEPTION
      WHEN insufficient_privilege THEN
        EXECUTE format('CREATE ROLE %I LOGIN PASSWORD %L CREATEDB', r, p);
    END;
  ELSE
    EXECUTE format('ALTER ROLE %I WITH LOGIN PASSWORD %L CREATEDB', r, p);
  END IF;
END
\$\$;
EOSQL
  for dbname in temporal temporal_visibility; do
    exists="$(psql_app -At -c "SELECT 1 FROM pg_database WHERE datname = '${dbname}'")"
    if [ "$exists" != "1" ]; then
      echo "[managed-postgres] creating database ${dbname}"
      psql_app -c "CREATE DATABASE \"${dbname}\" OWNER \"${TEMPORAL_USER}\""
    fi
  done
fi

echo "[managed-postgres] bootstrap complete"
