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

case "$TEMPORAL_USER" in
  ''|*[!A-Za-z0-9_]*)
    echo "ensure-temporal-role.sh: TEMPORAL_DB_USER must be a plain identifier" >&2
    exit 1
    ;;
esac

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

# Temporal auto-setup skips CREATE DATABASE when the database name equals the
# role name (both default to "temporal"), expecting the Postgres image to have
# created that database. This image only creates POSTGRES_DB, so create the
# Temporal databases here. CREATE DATABASE cannot run inside the DO block above.
for dbname in temporal temporal_visibility; do
  exists=$(psql -v ON_ERROR_STOP=1 --username "${POSTGRES_USER}" --dbname "${POSTGRES_DB}" -At \
    -c "SELECT 1 FROM pg_database WHERE datname = '${dbname}'")
  if [ "$exists" != "1" ]; then
    echo "Creating database ${dbname} owned by ${TEMPORAL_USER}"
    psql -v ON_ERROR_STOP=1 --username "${POSTGRES_USER}" --dbname "${POSTGRES_DB}" \
      -c "CREATE DATABASE \"${dbname}\" OWNER \"${TEMPORAL_USER}\""
  fi
done

# Existing installs created Temporal tables as the bootstrap role. Database
# ownership alone does not transfer those tables, so schema setup then fails
# with "permission denied for table schema_version".
transfer_temporal_objects() {
  dbname="$1"
  exists=$(psql -v ON_ERROR_STOP=1 --username "${POSTGRES_USER}" --dbname "${POSTGRES_DB}" -At \
    -c "SELECT 1 FROM pg_database WHERE datname = '${dbname}'")
  if [ "$exists" != "1" ]; then
    return 0
  fi

  psql -v ON_ERROR_STOP=1 --username "${POSTGRES_USER}" --dbname "$dbname" <<EOSQL
DO \$\$
DECLARE
  target name := ${USER_LIT};
  obj record;
BEGIN
  FOR obj IN
    SELECT n.nspname, c.relname, c.relkind
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
      AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
      AND pg_get_userbyid(c.relowner) <> target
      AND NOT (
        c.relkind = 'S'
        AND EXISTS (
          SELECT 1
          FROM pg_depend d
          WHERE d.objid = c.oid
            AND d.classid = 'pg_class'::regclass
            AND d.deptype IN ('a', 'i')
        )
      )
  LOOP
    IF obj.relkind = 'S' THEN
      EXECUTE format('ALTER SEQUENCE %I.%I OWNER TO %I', obj.nspname, obj.relname, target);
    ELSIF obj.relkind = 'v' THEN
      EXECUTE format('ALTER VIEW %I.%I OWNER TO %I', obj.nspname, obj.relname, target);
    ELSIF obj.relkind = 'm' THEN
      EXECUTE format('ALTER MATERIALIZED VIEW %I.%I OWNER TO %I', obj.nspname, obj.relname, target);
    ELSIF obj.relkind = 'f' THEN
      EXECUTE format('ALTER FOREIGN TABLE %I.%I OWNER TO %I', obj.nspname, obj.relname, target);
    ELSE
      EXECUTE format('ALTER TABLE %I.%I OWNER TO %I', obj.nspname, obj.relname, target);
    END IF;
  END LOOP;

  FOR obj IN
    SELECT p.oid::regprocedure AS signature, p.prokind
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
      AND pg_get_userbyid(p.proowner) <> target
  LOOP
    IF obj.prokind = 'p' THEN
      EXECUTE format('ALTER PROCEDURE %s OWNER TO %I', obj.signature, target);
    ELSIF obj.prokind = 'a' THEN
      EXECUTE format('ALTER AGGREGATE %s OWNER TO %I', obj.signature, target);
    ELSE
      EXECUTE format('ALTER FUNCTION %s OWNER TO %I', obj.signature, target);
    END IF;
  END LOOP;

  EXECUTE format('GRANT ALL ON SCHEMA public TO %I', target);
END
\$\$;
EOSQL
}

transfer_temporal_objects temporal
transfer_temporal_objects temporal_visibility
