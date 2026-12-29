#!/bin/sh
# SPDX-License-Identifier: AGPL-3.0-only
# Refuse to start the pinned Temporal server against a schema from an older
# minor version. Fresh databases are allowed through so the schema job can
# create the current schema. Existing volumes must walk
# scripts/upgrade_temporal.sh one minor at a time.
set -eu

HISTORY_EXPECT="${TEMPORAL_HISTORY_SCHEMA:?TEMPORAL_HISTORY_SCHEMA is required}"
VISIBILITY_EXPECT="${TEMPORAL_VISIBILITY_SCHEMA:?TEMPORAL_VISIBILITY_SCHEMA is required}"

db_state() {
  dbname="$1"
  exists=$(psql -d postgres -At -c "SELECT 1 FROM pg_database WHERE datname = '${dbname}'")
  if [ "$exists" != "1" ]; then
    echo "missing"
    return
  fi
  has_table=$(psql -d "$dbname" -At -c "SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'schema_version'")
  if [ "$has_table" != "1" ]; then
    echo "fresh"
    return
  fi
  version=$(psql -d "$dbname" -At -c "SELECT curr_version FROM schema_version LIMIT 1")
  if [ -z "$version" ]; then
    echo "fresh"
    return
  fi
  echo "$version"
}

history=$(db_state temporal)
visibility=$(db_state temporal_visibility)

if [ "$history" = "fresh" ] && [ "$visibility" = "fresh" ]; then
  echo "Temporal databases have no schema yet; the schema job will create ${HISTORY_EXPECT}/${VISIBILITY_EXPECT}."
  exit 0
fi

if [ "$history" = "$HISTORY_EXPECT" ] && [ "$visibility" = "$VISIBILITY_EXPECT" ]; then
  echo "Temporal schema is current (${history}/${visibility})."
  exit 0
fi

echo "Temporal schema is history=${history} visibility=${visibility}; this release expects ${HISTORY_EXPECT}/${VISIBILITY_EXPECT}." >&2
echo "Do not jump an existing Temporal database across minor versions." >&2
echo "Run ./scripts/upgrade_temporal.sh, then start the stack again." >&2
exit 1
