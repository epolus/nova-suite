#!/usr/bin/env bash
# Generate RSA key pair for Nova Suite RS256 session JWTs.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SECRETS_DIR="${ROOT_DIR}/secrets"
PRIVATE_KEY="${SECRETS_DIR}/jwt-private.pem"
PUBLIC_KEY="${SECRETS_DIR}/jwt-public.pem"

FORCE=false
while [[ $# -gt 0 ]]; do
  case "$1" in
    -f|--force) FORCE=true; shift ;;
    -h|--help)
      echo "Usage: $0 [--force]"
      echo "  --force  Replace existing jwt-*.pem files"
      exit 0
      ;;
    *) echo "Unknown option: $1" >&2; exit 1 ;;
  esac
done

mkdir -p "${SECRETS_DIR}"

if [[ -f "${PRIVATE_KEY}" || -f "${PUBLIC_KEY}" ]]; then
  if $FORCE; then
    rm -f "${PRIVATE_KEY}" "${PUBLIC_KEY}"
  else
    echo "JWT key files already exist in ${SECRETS_DIR}."
    echo "Remove them first, or run: $0 --force"
    exit 1
  fi
fi

openssl genrsa -out "${PRIVATE_KEY}" 2048
openssl rsa -in "${PRIVATE_KEY}" -pubout -out "${PUBLIC_KEY}"
# Owner-only permissions on the private signing key; public key may be world-readable.
# The engine container runs as uid 1001, so that user must own the private key.
chmod 600 "${PRIVATE_KEY}"
chmod 644 "${PUBLIC_KEY}"
if ! chown 1001:1001 "${PRIVATE_KEY}" "${PUBLIC_KEY}" 2>/dev/null; then
  echo "Warning: could not give uid 1001 the JWT keys. The engine container cannot read a mode 600 key owned by another user." >&2
  echo "Run: sudo chown 1001:1001 ${PRIVATE_KEY} ${PUBLIC_KEY}" >&2
fi

echo "Created:"
echo "  ${PRIVATE_KEY} (mode 600)"
echo "  ${PUBLIC_KEY} (mode 644)"
echo "Note: ensure uid 1001 (nova) owns ${PRIVATE_KEY} when mounting into Docker (sudo chown 1001:1001 ${PRIVATE_KEY})."