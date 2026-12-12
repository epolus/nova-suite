#!/bin/sh
# SPDX-License-Identifier: AGPL-3.0-only
# Idempotent Temporal database role. Temporal auto-setup must not use the
# bootstrap superuser. CREATEDB is required so auto-setup can create its databases.
set -eu

TEMPORAL_USER="${TEMPORAL_DB_USER:-temporal}"
TEMPORAL_PASSWORD="${TEMPORAL_DB_PASSWORD:-${POSTGRES_PASSWORD:-}}"

if [ -z "$TEMPORAL_PASSWORD" ]; then
  echo "ensure-temporal-role.sh: TEMPORAL_DB_PASSWORD or POSTGRES_PASSWORD must be set" >&2
  exit 1
fi

sql_literal() {
  printf "'%s'" "$(printf '%s' "$1" | sed "s/'/''/g")"
}

USER_LIT=$(sql_literal "$TEMPORAL_USER")
PASS_LIT=$(sql_literal "$TEMPORAL_PASSWORD")

psql -v ON_ERROR_STOP=1 --username "${POSTGRES_USER}" --dbname "${POSTGRES_DB}" <<EOSQL
DO \$\$
DECLARE
  r name := ${USER_LIT};
  p text := ${PASS_LIT};
  dbname text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
    EXECUTE format(
      'CREATE ROLE %I LOGIN PASSWORD %L NOSUPERUSER CREATEDB NOCREATEROLE NOBYPASSRLS',
      r, p
    );
  ELSE
    EXECUTE format(
      'ALTER ROLE %I WITH LOGIN PASSWORD %L NOSUPERUSER CREATEDB NOCREATEROLE NOBYPASSRLS',
      r, p
    );
  END IF;
  FOREACH dbname IN ARRAY ARRAY['temporal', 'temporal_visibility'] LOOP
    IF EXISTS (SELECT 1 FROM pg_database WHERE datname = dbname) THEN
      EXECUTE format('ALTER DATABASE %I OWNER TO %I', dbname, r);
      EXECUTE format('GRANT ALL PRIVILEGES ON DATABASE %I TO %I', dbname, r);
    END IF;
  END LOOP;
END
\$\$;
EOSQL
