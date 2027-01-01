#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
# Logical backup that keeps roles, grants, Temporal databases, uploads, and keys.
set -euo pipefail

POSTGRES_HOST="${POSTGRES_HOST:-localhost}"
POSTGRES_PORT="${POSTGRES_PORT:-5432}"
POSTGRES_DB="${POSTGRES_DB:-nova}"
POSTGRES_USER="${POSTGRES_USER:-nova_app}"
POSTGRES_PASSWORD="${POSTGRES_PASSWORD:-changeme}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
UPLOAD_DIR="${UPLOAD_DIR:-./uploads}"
SECRETS_DIR="${SECRETS_DIR:-./secrets}"

mkdir -p "${BACKUP_DIR}"
STAMP="$(date +%Y%m%d_%H%M%S)"
OUT_DIR="${BACKUP_DIR}/nova_${STAMP}"
mkdir -p "${OUT_DIR}"
chmod 700 "${OUT_DIR}"

export PGPASSWORD="${POSTGRES_PASSWORD}"

# After nova_definer owns FORCE RLS tables, dump as that role so rows are visible
# without a customer superuser (RDS / Azure Flexible Server).
if psql --host="${POSTGRES_HOST}" --port="${POSTGRES_PORT}" --username="${POSTGRES_USER}" \
    --dbname="${POSTGRES_DB}" -At -c "SELECT 1 FROM pg_roles WHERE rolname = 'nova_definer'" | grep -q 1; then
  export PGOPTIONS="${PGOPTIONS:+$PGOPTIONS }-c role=nova_definer"
fi

echo "Creating backup at ${OUT_DIR}"

pg_dumpall \
  --host="${POSTGRES_HOST}" \
  --port="${POSTGRES_PORT}" \
  --username="${POSTGRES_USER}" \
  --globals-only \
  > "${OUT_DIR}/globals.sql"

pg_dump \
  --host="${POSTGRES_HOST}" \
  --port="${POSTGRES_PORT}" \
  --username="${POSTGRES_USER}" \
  --dbname="${POSTGRES_DB}" \
  --format=custom \
  --clean \
  --if-exists \
  --file="${OUT_DIR}/nova.dump"

for temporal_db in temporal temporal_visibility; do
  if psql --host="${POSTGRES_HOST}" --port="${POSTGRES_PORT}" --username="${POSTGRES_USER}" \
      --dbname="${POSTGRES_DB}" -At -c "SELECT 1 FROM pg_database WHERE datname = '${temporal_db}'" | grep -q 1; then
    pg_dump \
      --host="${POSTGRES_HOST}" \
      --port="${POSTGRES_PORT}" \
      --username="${POSTGRES_USER}" \
      --dbname="${temporal_db}" \
      --format=custom \
      --clean \
      --if-exists \
      --file="${OUT_DIR}/${temporal_db}.dump"
  fi
done

if [[ -d "${UPLOAD_DIR}" ]]; then
  tar -C "${UPLOAD_DIR}" -czf "${OUT_DIR}/uploads.tar.gz" .
fi

mkdir -p "${OUT_DIR}/keys"
chmod 700 "${OUT_DIR}/keys"
if [[ -d "${SECRETS_DIR}" ]]; then
  cp -a "${SECRETS_DIR}/." "${OUT_DIR}/keys/" || true
fi
if [[ -n "${CREDENTIALS_MASTER_KEY:-}" ]]; then
  printf '%s\n' "${CREDENTIALS_MASTER_KEY}" > "${OUT_DIR}/keys/CREDENTIALS_MASTER_KEY"
fi
if [[ -n "${CATALOG_AUTOMATION_SHARED_KEY:-}" ]]; then
  printf '%s\n' "${CATALOG_AUTOMATION_SHARED_KEY}" > "${OUT_DIR}/keys/CATALOG_AUTOMATION_SHARED_KEY"
fi
chmod -R go-rwx "${OUT_DIR}/keys" || true

cat > "${OUT_DIR}/KEY_BACKUP.txt" <<'EOF'
Store this directory offline. It may contain JWT private keys and the
credentials master key. Restore keys before starting nova-engine.
Rotate CREDENTIALS_MASTER_KEY only with scripts/rotate_credentials_master_key.mjs
so existing tenant_credentials rows are re-encrypted first.
EOF

echo "Backup completed: ${OUT_DIR}"
