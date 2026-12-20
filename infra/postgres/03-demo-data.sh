#!/bin/sh
# SPDX-License-Identifier: AGPL-3.0-only
# Load the scenario demo dataset only when explicitly requested.
# Published images ship without it so a fresh deployment starts on an empty tenant.
set -eu

DEMO_SQL="${NOVA_DEMO_DATA_FILE:-/opt/nova/demo-data.sql}"

case "${NOVA_LOAD_DEMO_DATA:-false}" in
  1 | true | TRUE | True | yes | YES) ;;
  *)
    echo "03-demo-data.sh: skipping demo data (set NOVA_LOAD_DEMO_DATA=true to load it)"
    # Non-demo deployment hardening: disable extra seeded demo personas and replace
    # the default admin123 password so a fresh deployment never ships with known creds.
    ADMIN_PASSWORD="${NOVA_INITIAL_ADMIN_PASSWORD:-}"
    GENERATED_PASSWORD=false
    if [ -z "$ADMIN_PASSWORD" ]; then
      ADMIN_PASSWORD="$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')"
      GENERATED_PASSWORD=true
    fi
    psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
      -v admin_pw="$ADMIN_PASSWORD" <<'SQL'
UPDATE users
   SET is_active = false
 WHERE email IN (
   'fulfiller@acme.local',
   'user@acme.local',
   'knowledge@acme.local',
   'network@acme.local',
   'dba@acme.local',
   'appsupport@acme.local',
   'changemgr@acme.local',
   'sales@acme.local',
   'finance@acme.local'
 );
UPDATE users
   SET password_hash = crypt(:'admin_pw', gen_salt('bf', 12))
 WHERE email = 'admin@acme.local';
SQL
    if [ "$GENERATED_PASSWORD" = "true" ]; then
      echo "================================================================================" >&2
      echo "03-demo-data.sh: Initial admin password generated for admin@acme.local:" >&2
      echo "  $ADMIN_PASSWORD" >&2
      echo "Change this password immediately or set NOVA_INITIAL_ADMIN_PASSWORD before init." >&2
      echo "================================================================================" >&2
    else
      echo "03-demo-data.sh: Configured initial password for admin@acme.local from NOVA_INITIAL_ADMIN_PASSWORD."
    fi
    exit 0
    ;;
esac

if [ ! -f "$DEMO_SQL" ]; then
  echo "03-demo-data.sh: NOVA_LOAD_DEMO_DATA is set but $DEMO_SQL is missing" >&2
  exit 1
fi

echo "03-demo-data.sh: loading demo data from $DEMO_SQL"
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -f "$DEMO_SQL"
