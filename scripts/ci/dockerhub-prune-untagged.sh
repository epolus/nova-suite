#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
# Delete untagged manifests from the shared Docker Hub repository.
# Mutable tags like engine-latest leave the previous digest untagged when they
# move; this removes those orphans (and leftover attestation manifests).
#
# Requires DOCKERHUB_USERNAME and DOCKERHUB_TOKEN (PAT with delete scope).
# Optional: DOCKERHUB_NAMESPACE, DOCKERHUB_REPOSITORY, GRACE_DAYS (default 0),
# DRY_RUN=1.
set -euo pipefail

: "${DOCKERHUB_USERNAME:?DOCKERHUB_USERNAME is required}"
: "${DOCKERHUB_TOKEN:?DOCKERHUB_TOKEN is required}"

NAMESPACE="${DOCKERHUB_NAMESPACE:-${DOCKERHUB_USERNAME}}"
REPO="${DOCKERHUB_REPOSITORY:-nova-suite}"
GRACE_DAYS="${GRACE_DAYS:-0}"
DRY_RUN="${DRY_RUN:-0}"
API="https://hub.docker.com/v2/namespaces/${NAMESPACE}/repositories/${REPO}/manifests"
cutoff="$(date -u -d "${GRACE_DAYS} days ago" +%Y-%m-%dT%H:%M:%SZ)"

token="$(
  jq -n --arg id "${DOCKERHUB_USERNAME}" --arg secret "${DOCKERHUB_TOKEN}" \
    '{identifier: $id, secret: $secret}' \
  | curl -fsS -X POST https://hub.docker.com/v2/auth/token \
      -H 'Content-Type: application/json' --data @- \
  | jq -r '.access_token // empty'
)"
if [[ -z "${token}" ]]; then
  echo "Docker Hub authentication failed" >&2
  exit 1
fi
auth=(-H "Authorization: Bearer ${token}")
failures=0

list_manifests() {
  local key="" page
  while :; do
    page="$(
      curl -fsS -G "${auth[@]}" --data-urlencode page_size=100 \
        ${key:+--data-urlencode "last_evaluated_key=${key}"} \
        "${API}"
    )"
    jq -c '.manifests[]?' <<<"${page}"
    key="$(jq -r '.last_evaluated_key // empty' <<<"${page}")"
    [[ -n "${key}" ]] || break
  done
}

delete_digests() {
  local response status
  if [[ "${DRY_RUN}" == "1" ]]; then
    local digest
    for digest in "$@"; do
      echo "DRY_RUN would delete ${digest}"
    done
    return 0
  fi
  response="$(mktemp)"
  status="$(
    jq -n '{digests: $ARGS.positional}' --args "$@" \
    | curl -sS -o "${response}" -w '%{http_code}' -X DELETE "${auth[@]}" \
        -H 'Content-Type: application/json' --data @- "${API}"
  )" || status=000
  if [[ "${status}" == 2* ]]; then
    jq -r '
      .status
      | to_entries[]?
      | "  \(.key) \(.value.status.status)\(if .value.status.message then ": " + .value.status.message else "" end)"
    ' "${response}" || true
    if jq -e '
      .status
      | to_entries
      | any(.value.status.status != "success" and .value.status.status != "blocked")
    ' "${response}" >/dev/null 2>&1; then
      failures=$((failures + 1))
    fi
  elif [[ "$#" -gt 1 ]]; then
    local half=$(($# / 2))
    echo "HTTP ${status} for $# digests; retrying in two halves"
    delete_digests "${@:1:half}"
    delete_digests "${@:half+1}"
  else
    echo "$1 HTTP ${status}: $(head -c 300 "${response}")" >&2
    failures=$((failures + 1))
  fi
  rm -f "${response}"
}

prune() {
  local kind="$1" label="$2"
  local -a candidates=()
  mapfile -t candidates < <(
    list_manifests | jq -r --arg cutoff "${cutoff}" "
      select(
        ((.tags // []) | length) == 0
        and .last_pushed < \$cutoff
        and (.media_type | ${kind})
      )
      | .manifest_digest
    "
  )
  echo "${label}: ${#candidates[@]} untagged before ${cutoff}"
  local i
  for ((i = 0; i < ${#candidates[@]}; i += 50)); do
    delete_digests "${candidates[@]:i:50}"
  done
}

echo "Pruning ${NAMESPACE}/${REPO} (grace=${GRACE_DAYS}d, dry_run=${DRY_RUN})"
# Indexes first so platform/attestation children become unreferenced, then the rest.
prune 'test("index|manifest\\.list")' "Indexes"
prune 'test("index|manifest\\.list") | not' "Image manifests"

if [[ "${failures}" -gt 0 ]]; then
  echo "::warning::${failures} Docker Hub deletion batch(es) failed; next run retries."
fi
