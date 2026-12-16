#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
# Delete historical component-sha-* tags from the shared Docker Hub repository.
# Requires DOCKERHUB_USERNAME and DOCKERHUB_TOKEN (PAT with delete scope).
set -euo pipefail

: "${DOCKERHUB_USERNAME:?DOCKERHUB_USERNAME is required}"
: "${DOCKERHUB_TOKEN:?DOCKERHUB_TOKEN is required}"

NAMESPACE="${DOCKERHUB_NAMESPACE:-${DOCKERHUB_USERNAME}}"
REPO="${DOCKERHUB_REPOSITORY:-nova-suite}"
DRY_RUN="${DRY_RUN:-0}"

login_json="$(curl -fsS -H 'Content-Type: application/json' \
  -X POST \
  -d "{\"username\":\"${DOCKERHUB_USERNAME}\",\"password\":\"${DOCKERHUB_TOKEN}\"}" \
  https://hub.docker.com/v2/users/login/)"
token="$(python3 -c 'import json,sys; print(json.load(sys.stdin)["token"])' <<<"${login_json}")"
auth_header="Authorization: JWT ${token}"

tags=()
url="https://hub.docker.com/v2/repositories/${NAMESPACE}/${REPO}/tags?page_size=100&ordering=last_updated"
while [[ -n "${url}" && "${url}" != "null" ]]; do
  page="$(curl -fsS -H "${auth_header}" "${url}")"
  mapfile -t page_tags < <(python3 -c '
import json,sys
d=json.load(sys.stdin)
for t in d.get("results") or []:
  name=t.get("name") or ""
  if "-sha-" in name:
    print(name)
print("NEXT", d.get("next") or "")
' <<<"${page}")
  next_url=""
  for line in "${page_tags[@]}"; do
    if [[ "${line}" == NEXT* ]]; then
      next_url="${line#NEXT }"
    elif [[ -n "${line}" ]]; then
      tags+=("${line}")
    fi
  done
  url="${next_url}"
done

echo "Found ${#tags[@]} sha tags in ${NAMESPACE}/${REPO}"
if [[ "${#tags[@]}" -eq 0 ]]; then
  exit 0
fi

deleted=0
failed=0
for tag in "${tags[@]}"; do
  if [[ "${DRY_RUN}" == "1" ]]; then
    echo "DRY_RUN would delete ${tag}"
    deleted=$((deleted + 1))
    continue
  fi
  code="$(curl -sS -o /tmp/dockerhub-delete-tag.out -w '%{http_code}' \
    -X DELETE \
    -H "${auth_header}" \
    -H 'Accept: application/json' \
    "https://hub.docker.com/v2/repositories/${NAMESPACE}/${REPO}/tags/${tag}/")"
  if [[ "${code}" == "204" || "${code}" == "200" ]]; then
    deleted=$((deleted + 1))
    echo "deleted ${tag}"
  else
    failed=$((failed + 1))
    echo "failed ${tag} HTTP ${code}: $(cat /tmp/dockerhub-delete-tag.out)" >&2
  fi
done

echo "Deleted ${deleted}; failed ${failed}"
[[ "${failed}" -eq 0 ]]
