# ─── Nova Engine – Multi-stage Docker Build ───
FROM node:24-alpine AS base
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
COPY packages/nova-engine/tsconfig.json packages/nova-engine/tsconfig.json
COPY packages/nova-engine/src packages/nova-engine/src
RUN npm run -w packages/nova-shared build && npm run -w packages/nova-engine build

# ─── Production ───
FROM base AS production
ENV NODE_ENV=production
WORKDIR /app

COPY --from=deps /app /app
COPY --from=build /app/packages/nova-engine/dist /app/packages/nova-engine/dist
COPY --from=build /app/packages/nova-engine/package.json /app/packages/nova-engine/package.json
COPY --from=build /app/packages/nova-shared /app/packages/nova-shared
COPY infra/postgres/migrations /app/infra/postgres/migrations
COPY infra/postgres/init.sql infra/postgres/rls.sql infra/postgres/04-runtime-grants.sql infra/postgres/05-managed-definer.sql /app/infra/postgres/

# Runtime starts with node. Drop the bundled npm (and its vulnerable tar) and
# the Temporal Cargo.lock files that the publish scan treats as installed crates.
RUN npm prune --omit=dev \
 && apk upgrade --no-cache \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
 && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
 && find /app/node_modules -name Cargo.lock -delete

# Non-root user for security. /secrets is created here so that an empty named
# volume mounted over it inherits nova's ownership and the key generator can write.
RUN addgroup -g 1001 -S nodejs && \
    adduser -S nova -u 1001 && \
    mkdir -p /data/uploads /secrets && chown nova:nodejs /data/uploads /secrets
USER nova

EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=3s --start-period=10s \
  CMD wget -q --spider http://localhost:4000/health || exit 1

CMD ["node", "packages/nova-engine/dist/index.js"]
