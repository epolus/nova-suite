#!/bin/sh
# SPDX-License-Identifier: AGPL-3.0-only
# Rebuild the official Caddy release with the library versions that fix the
# HIGH findings Trivy reports in /usr/bin/caddy. Drop this rebuild when an
# upstream Caddy release ships those versions itself.
set -eu

mkdir -p /out
xcaddy build v2.11.9 \
  --output /out/caddy \
  --replace github.com/klauspost/compress=github.com/klauspost/compress@v1.20.2 \
  --replace golang.org/x/net=golang.org/x/net@v0.62.0

/out/caddy version
