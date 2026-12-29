#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
# Upgrade an existing Temporal 1.24 Compose volume to the server version
# pinned in docker-compose.yml. Walks one minor version at a time.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
COMPOSE_FILE="${COMPOSE_FILE:-${ROOT_DIR}/docker-compose.yml}"
STATE_FILE="${ROOT_DIR}/.temporal-upgrade-state"
BACKUP_ROOT="${BACKUP_DIR:-${ROOT_DIR}/backups}"
SETTLE_SECONDS="${TEMPORAL_UPGRADE_SETTLE_SECONDS:-20}"
ASSUME_YES=false

# Latest patch of each minor after the 1.24 line this stack shipped.
# 1.30.10 and 1.31.7 are at or after the PostgreSQL visibility rebuild fixes
# in 1.30.5 and 1.31.3.
PATH_VERSIONS=(1.25.2 1.26.3 1.27.4 1.28.4 1.29.7 1.30.10 1.31.7 1.32.4 1.33.0)

usage() {
  cat <<'EOF'
Usage: ./scripts/upgrade_temporal.sh [--yes]

Upgrade the Compose Temporal databases from the old 1.24 auto-setup server
to the temporalio/server version pinned in the Compose file.

The script stops the worker and Temporal, dumps the temporal databases,
updates schema and starts each minor version in order, then brings the
stack back up. Fresh installs do not need this script.

Options:
  --yes    Run without the confirmation prompt
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --yes) ASSUME_YES=true; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown argument: $1" >&2; usage >&2; exit 1 ;;
  esac
done

cd "$ROOT_DIR"

# Read Compose env values without executing .env. Unquoted values such as
# OIDC_SCOPE=openid email profile are valid for Compose and invalid for bash.
env_value() {
  local key="$1"
  local line=""
  if [[ -f "${ROOT_DIR}/.env" ]]; then
    line="$(grep -E "^${key}=" "${ROOT_DIR}/.env" | tail -n 1 || true)"
  fi
  line="${line#*=}"
  line="${line%\"}"
  line="${line#\"}"
  line="${line%\'}"
  line="${line#\'}"
  printf '%s' "$line"
}

if [[ -z "${POSTGRES_USER:-}" ]]; then
  POSTGRES_USER="$(env_value POSTGRES_USER)"
fi
if [[ -z "${POSTGRES_PASSWORD:-}" ]]; then
  POSTGRES_PASSWORD="$(env_value POSTGRES_PASSWORD)"
fi
if [[ -z "${TEMPORAL_DB_USER:-}" ]]; then
  TEMPORAL_DB_USER="$(env_value TEMPORAL_DB_USER)"
fi
if [[ -z "${TEMPORAL_DB_PASSWORD:-}" ]]; then
  TEMPORAL_DB_PASSWORD="$(env_value TEMPORAL_DB_PASSWORD)"
fi

compose() {
  docker compose -f "$COMPOSE_FILE" "$@"
}

require_cmd() {
  command -v "$1" >/dev/null 2>&1 || { echo "Missing command: $1" >&2; exit 1; }
}

require_cmd docker

TARGET_VERSION="$(awk '
  $1 == "temporal:" { in_temporal=1; next }
  in_temporal && $1 == "image:" { print $2; exit }
  in_temporal && $1 ~ /^[A-Za-z0-9_.-]+:$/ { exit }
' "$COMPOSE_FILE")"
TARGET_VERSION="${TARGET_VERSION#temporalio/server:}"
if [[ -z "${TARGET_VERSION}" || "$TARGET_VERSION" == temporalio/* ]]; then
  echo "Compose file ${COMPOSE_FILE} does not pin temporalio/server." >&2
  echo "Update the Compose files before running this upgrade." >&2
  exit 1
fi
if [[ "${PATH_VERSIONS[-1]}" != "$TARGET_VERSION" ]]; then
  echo "Upgrade path ends at ${PATH_VERSIONS[-1]}, but Compose pins ${TARGET_VERSION}." >&2
  echo "Update PATH_VERSIONS in scripts/upgrade_temporal.sh to match the Compose pin." >&2
  exit 1
fi

PG_CONTAINER="$(compose ps -q postgres)"
if [[ -z "$PG_CONTAINER" ]]; then
  echo "Postgres is not running. Start it with: docker compose up -d postgres" >&2
  exit 1
fi

NETWORK="$(docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}}{{end}}' "$PG_CONTAINER")"
PG_USER="${POSTGRES_USER:-nova_app}"
TEMPORAL_USER="${TEMPORAL_DB_USER:-temporal}"
TEMPORAL_PASSWORD="${TEMPORAL_DB_PASSWORD:-${POSTGRES_PASSWORD:-}}"
if [[ -z "$TEMPORAL_PASSWORD" ]]; then
  TEMPORAL_PASSWORD="$(docker exec "$PG_CONTAINER" printenv POSTGRES_PASSWORD || true)"
fi
if [[ -z "$TEMPORAL_PASSWORD" ]]; then
  echo "TEMPORAL_DB_PASSWORD or POSTGRES_PASSWORD is required." >&2
  exit 1
fi

psql_db() {
  local db="$1"
  shift
  docker exec -e PGPASSWORD="${POSTGRES_PASSWORD:-$TEMPORAL_PASSWORD}" "$PG_CONTAINER" \
    psql -U "$PG_USER" -d "$db" -v ON_ERROR_STOP=1 "$@"
}

schema_version() {
  local db="$1"
  local has
  has="$(psql_db "$db" -At -c "SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'schema_version'" || true)"
  if [[ "$has" != "1" ]]; then
    echo "fresh"
    return
  fi
  psql_db "$db" -At -c "SELECT curr_version FROM schema_version LIMIT 1"
}

HISTORY_SCHEMA="$(schema_version temporal)"
VISIBILITY_SCHEMA="$(schema_version temporal_visibility)"

if [[ "$HISTORY_SCHEMA" == "fresh" && "$VISIBILITY_SCHEMA" == "fresh" ]]; then
  echo "Temporal databases are empty. Start the stack normally; the schema job creates the current schema."
  exit 0
fi

if [[ "$HISTORY_SCHEMA" == "1.19" && "$VISIBILITY_SCHEMA" == "1.15" && ! -f "$STATE_FILE" ]]; then
  echo "Temporal schema is already at ${HISTORY_SCHEMA}/${VISIBILITY_SCHEMA}. Nothing to upgrade."
  exit 0
fi

echo "Current Temporal schema: history=${HISTORY_SCHEMA} visibility=${VISIBILITY_SCHEMA}"
echo "Target server: ${TARGET_VERSION}"
echo "Upgrade path: ${PATH_VERSIONS[*]}"
echo "History shard count stays unchanged. This stack uses 4 shards."
echo
echo "PostgreSQL visibility rebuilds run while crossing 1.30 and 1.31."
echo "Do not stop the schema update during those steps."

if [[ "$ASSUME_YES" != true ]]; then
  read -r -p "Type upgrade to continue: " answer
  if [[ "$answer" != "upgrade" ]]; then
    echo "Aborted."
    exit 1
  fi
fi

VIS_BYTES="$(psql_db temporal_visibility -At -c "SELECT pg_database_size('temporal_visibility')")"
FREE_KB="$(df -Pk "$ROOT_DIR" | awk 'NR==2 {print $4}')"
NEED_KB=$(( (VIS_BYTES * 2) / 1024 + 1 ))
if [[ "$FREE_KB" -lt "$NEED_KB" ]]; then
  echo "Not enough free disk for the visibility rebuild." >&2
  echo "Need about ${NEED_KB} KiB free, have ${FREE_KB} KiB." >&2
  exit 1
fi

pull_image() {
  local image="$1"
  if docker image inspect "$image" >/dev/null 2>&1; then
    return 0
  fi
  local attempt=1
  local pull_log
  pull_log="$(mktemp)"
  while true; do
    if docker pull "$image" >"$pull_log" 2>&1; then
      cat "$pull_log" >&2
      rm -f "$pull_log"
      return 0
    fi
    if grep -Eqi 'manifest unknown|not found' "$pull_log"; then
      rm -f "$pull_log"
      return 1
    fi
    # Docker Hub unauthenticated pulls are tightly quotaed. The public mirror
    # serves the same tags and can be retagged to the Compose image name.
    if docker pull "mirror.gcr.io/${image}" >&2 && docker tag "mirror.gcr.io/${image}" "$image"; then
      rm -f "$pull_log"
      return 0
    fi
    if [[ "$attempt" -ge 6 ]]; then
      echo "Failed to pull ${image}" >&2
      cat "$pull_log" >&2 || true
      rm -f "$pull_log"
      return 1
    fi
    attempt=$((attempt + 1))
    sleep 20
  done
}

resolve_admin_tools() {
  local version="$1"
  local minor="${version%.*}"
  local candidate
  # Prefer a tag that is already local. Patch tags such as 1.25.2 are not
  # always published for admin-tools; the minor tag is the matching fallback.
  for candidate in "$version" "$minor"; do
    if docker image inspect "temporalio/admin-tools:${candidate}" >/dev/null 2>&1; then
      echo "$candidate"
      return 0
    fi
  done
  for candidate in "$version" "$minor"; do
    if pull_image "temporalio/admin-tools:${candidate}"; then
      echo "$candidate"
      return 0
    fi
  done
  echo "No admin-tools image found for Temporal ${version}" >&2
  return 1
}

echo "Pulling Temporal images for the upgrade path..."
for version in "${PATH_VERSIONS[@]}"; do
  pull_image "temporalio/server:${version}"
  resolve_admin_tools "$version" >/dev/null
done

echo "Stopping worker, Temporal UI, and Temporal..."
compose stop nova-worker temporal-ui temporal >/dev/null || true
# The previous release ran auto-setup in the temporal service. Stop it even if
# the Compose file has already been replaced and the container is orphaned.
docker rm -f nova-suite-temporal-1 nova-temporal-upgrade >/dev/null 2>&1 || true

STAMP="$(date +%Y%m%d_%H%M%S)"
BACKUP_DIR="${BACKUP_ROOT}/temporal_upgrade_${STAMP}"
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"
echo "Dumping Temporal databases to ${BACKUP_DIR}"
for db in temporal temporal_visibility; do
  docker exec "$PG_CONTAINER" pg_dump -U "$PG_USER" -d "$db" --format=custom --file="/tmp/${db}.dump"
  docker cp "${PG_CONTAINER}:/tmp/${db}.dump" "${BACKUP_DIR}/${db}.dump"
  docker exec "$PG_CONTAINER" rm -f "/tmp/${db}.dump"
done

DYNAMIC_CONFIG="${ROOT_DIR}/infra/temporal/dynamicconfig/docker.yaml"
if [[ ! -f "$DYNAMIC_CONFIG" ]]; then
  DYNAMIC_CONFIG="$(mktemp)"
  printf '{}\n' > "$DYNAMIC_CONFIG"
fi

run_schema_update() {
  local tools_tag="$1"
  echo "Updating schema with temporalio/admin-tools:${tools_tag}"
  docker run --rm --network "$NETWORK" \
    -e SQL_PASSWORD="$TEMPORAL_PASSWORD" \
    -e POSTGRES_SEEDS=postgres \
    -e POSTGRES_USER="$TEMPORAL_USER" \
    -e DB_PORT=5432 \
    -v "${ROOT_DIR}/infra/temporal/setup-schema.sh:/scripts/setup-schema.sh:ro" \
    --entrypoint /bin/sh \
    "temporalio/admin-tools:${tools_tag}" \
    /scripts/setup-schema.sh
}

wait_for_server() {
  local container="$1"
  local attempt=1
  while ! docker exec "$container" nc -z 127.0.0.1 7233 >/dev/null 2>&1; do
    if [[ "$attempt" -ge 40 ]]; then
      echo "Temporal ${container} did not open port 7233" >&2
      docker logs "$container" >&2 || true
      return 1
    fi
    if ! docker inspect -f '{{.State.Running}}' "$container" | grep -q true; then
      echo "Temporal ${container} exited before becoming healthy" >&2
      docker logs "$container" >&2 || true
      return 1
    fi
    attempt=$((attempt + 1))
    sleep 2
  done
}

start_server() {
  local version="$1"
  docker rm -f nova-temporal-upgrade >/dev/null 2>&1 || true
  echo "Starting temporalio/server:${version}"
  docker run -d --name nova-temporal-upgrade --network "$NETWORK" --network-alias temporal \
    -e DB=postgres12 \
    -e DB_PORT=5432 \
    -e POSTGRES_SEEDS=postgres \
    -e POSTGRES_USER="$TEMPORAL_USER" \
    -e POSTGRES_PWD="$TEMPORAL_PASSWORD" \
    -e BIND_ON_IP=0.0.0.0 \
    -e NUM_HISTORY_SHARDS=4 \
    -v "${DYNAMIC_CONFIG}:/etc/temporal/config/dynamicconfig/docker.yaml:ro" \
    "temporalio/server:${version}" >/dev/null
  wait_for_server nova-temporal-upgrade
  docker run --rm --network "$NETWORK" --entrypoint temporal \
    "temporalio/admin-tools:${TOOLS_TAG}" \
    operator cluster health --address temporal:7233 >/dev/null
  echo "Temporal ${version} is healthy; waiting ${SETTLE_SECONDS}s for startup work"
  sleep "$SETTLE_SECONDS"
}

START_INDEX=0
if [[ -f "$STATE_FILE" ]]; then
  completed="$(tr -d '[:space:]' < "$STATE_FILE")"
  for i in "${!PATH_VERSIONS[@]}"; do
    if [[ "${PATH_VERSIONS[$i]}" == "$completed" ]]; then
      START_INDEX=$((i + 1))
    fi
  done
  echo "Resuming after ${completed}"
fi

if [[ "$START_INDEX" -ge "${#PATH_VERSIONS[@]}" ]]; then
  echo "Upgrade path already completed."
else
  for ((i = START_INDEX; i < ${#PATH_VERSIONS[@]}; i++)); do
    version="${PATH_VERSIONS[$i]}"
    echo
    echo "=== ${version} ==="
    pull_image "temporalio/server:${version}"
    TOOLS_TAG="$(resolve_admin_tools "$version")"
    run_schema_update "$TOOLS_TAG"
    start_server "$version"
    docker rm -f nova-temporal-upgrade >/dev/null
    printf '%s\n' "$version" > "$STATE_FILE"
  done
fi

echo
echo "Starting the Compose stack on Temporal ${TARGET_VERSION}"
compose up -d
rm -f "$STATE_FILE"

echo "Temporal upgrade finished."
echo "Backup: ${BACKUP_DIR}"
echo "Verify: docker compose exec temporal-admin-tools temporal operator cluster system"
