# ─── Nova Worker – Multi-stage Docker Build ───
# Uses node:24-slim (Debian) because @temporalio/worker requires glibc
FROM node:26-slim AS base
WORKDIR /app

# ─── Dependencies ───
FROM base AS deps
COPY package.json package-lock.json ./
COPY packages/nova-shared/package.json packages/nova-shared/package.json
COPY packages/nova-engine/package.json packages/nova-engine/package.json
COPY packages/nova-worker/package.json packages/nova-worker/package.json
COPY packages/nova-web/package.json packages/nova-web/package.json
RUN npm ci

# ─── Build ───
FROM deps AS build
COPY packages/nova-shared/tsconfig.json packages/nova-shared/tsconfig.json
COPY packages/nova-shared/tsconfig.esm.json packages/nova-shared/tsconfig.esm.json
COPY packages/nova-shared/tsconfig.cjs.json packages/nova-shared/tsconfig.cjs.json
COPY packages/nova-shared/src packages/nova-shared/src
COPY packages/nova-worker/tsconfig.json packages/nova-worker/tsconfig.json
COPY packages/nova-worker/src packages/nova-worker/src
RUN npm run -w packages/nova-shared build && npm run -w packages/nova-worker build

# ─── Production ───
FROM base AS production
ENV NODE_ENV=production
WORKDIR /app

COPY --from=deps /app /app
COPY --from=build /app/packages/nova-worker/dist /app/packages/nova-worker/dist
COPY --from=build /app/packages/nova-worker/package.json /app/packages/nova-worker/package.json
COPY --from=build /app/packages/nova-shared /app/packages/nova-shared

# Runtime starts with node. Drop the bundled npm (and its vulnerable tar) and
# the Temporal Cargo.lock files that the publish scan treats as installed crates.
RUN npm prune --omit=dev \
 && apt-get update \
 && DEBIAN_FRONTEND=noninteractive apt-get upgrade -y \
 && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends login passwd \
 && rm -rf /var/lib/apt/lists/* \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
 && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
 && find /app/node_modules -name Cargo.lock -delete

RUN groupadd -g 1001 nodejs && \
    useradd -u 1001 -g nodejs -s /bin/sh nova
USER nova

# The worker touches this file after each successful DB heartbeat (every 30s).
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD node -e "const fs=require('fs');const t=Number(fs.readFileSync('/tmp/nova-worker-healthy','utf8'));process.exit(Date.now()-t<90000?0:1)" || exit 1

CMD ["node", "packages/nova-worker/dist/worker.js"]
