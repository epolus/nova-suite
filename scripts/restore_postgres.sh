#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
# Restore a versioned backup directory, or a legacy .sql.gz dump.
set -euo pipefail

if [[ $# -lt 1 ]]; then
  echo "Usage: $0 <backup-directory|backup.sql.gz>"
  exit 1
fi

BACKUP_PATH="$1"
POSTGRES_HOST="${POSTGRES_HOST:-localhost}"
POSTGRES_PORT="${POSTGRES_PORT:-5432}"
POSTGRES_DB="${POSTGRES_DB:-nova}"
POSTGRES_USER="${POSTGRES_USER:-nova_app}"
POSTGRES_PASSWORD="${POSTGRES_PASSWORD:-changeme}"
UPLOAD_DIR="${UPLOAD_DIR:-./uploads}"
SECRETS_DIR="${SECRETS_DIR:-./secrets}"

export PGPASSWORD="${POSTGRES_PASSWORD}"

if [[ -f "${BACKUP_PATH}" && "${BACKUP_PATH}" == *.sql.gz ]]; then
  echo "Restoring legacy dump ${BACKUP_PATH} into ${POSTGRES_DB} on ${POSTGRES_HOST}:${POSTGRES_PORT}"
  gunzip -c "${BACKUP_PATH}" | psql \
    --host="${POSTGRES_HOST}" \
    --port="${POSTGRES_PORT}" \
    --username="${POSTGRES_USER}" \
    --dbname="${POSTGRES_DB}" \
    --single-transaction \
    --set ON_ERROR_STOP=1
  echo "Restore completed."
  exit 0
fi

if [[ ! -d "${BACKUP_PATH}" ]]; then
  echo "Backup directory not found: ${BACKUP_PATH}"
  exit 1
fi

echo "Restoring ${BACKUP_PATH} into ${POSTGRES_DB} on ${POSTGRES_HOST}:${POSTGRES_PORT}"

if [[ -f "${BACKUP_PATH}/globals.sql" ]]; then
  psql \
    --host="${POSTGRES_HOST}" \
    --port="${POSTGRES_PORT}" \
    --username="${POSTGRES_USER}" \
    --dbname="${POSTGRES_DB}" \
    --set ON_ERROR_STOP=0 \
    -f "${BACKUP_PATH}/globals.sql"
fi

pg_restore \
  --host="${POSTGRES_HOST}" \
  --port="${POSTGRES_PORT}" \
  --username="${POSTGRES_USER}" \
  --dbname="${POSTGRES_DB}" \
  --clean \
  --if-exists \
  --no-owner \
  "${BACKUP_PATH}/nova.dump" || true

for temporal_db in temporal temporal_visibility; do
  if [[ -f "${BACKUP_PATH}/${temporal_db}.dump" ]]; then
    psql \
      --host="${POSTGRES_HOST}" \
      --port="${POSTGRES_PORT}" \
      --username="${POSTGRES_USER}" \
      --dbname="${POSTGRES_DB}" \
      -c "SELECT 1 FROM pg_database WHERE datname = '${temporal_db}'" | grep -q 1 \
      || psql --host="${POSTGRES_HOST}" --port="${POSTGRES_PORT}" --username="${POSTGRES_USER}" \
           --dbname="${POSTGRES_DB}" -c "CREATE DATABASE ${temporal_db}"
    pg_restore \
      --host="${POSTGRES_HOST}" \
      --port="${POSTGRES_PORT}" \
      --username="${POSTGRES_USER}" \
      --dbname="${temporal_db}" \
      --clean \
      --if-exists \
      --no-owner \
      "${BACKUP_PATH}/${temporal_db}.dump" || true
  fi
done

if [[ -f "${BACKUP_PATH}/uploads.tar.gz" ]]; then
  mkdir -p "${UPLOAD_DIR}"
  tar -C "${UPLOAD_DIR}" -xzf "${BACKUP_PATH}/uploads.tar.gz"
fi

if [[ -d "${BACKUP_PATH}/keys" ]]; then
  mkdir -p "${SECRETS_DIR}"
  cp -a "${BACKUP_PATH}/keys/." "${SECRETS_DIR}/"
  echo "Keys restored into ${SECRETS_DIR}. Review KEY_BACKUP.txt before starting services."
fi

echo "Restore completed."
