FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/nova-shared/package.json packages/nova-shared/package.json
COPY packages/nova-engine/package.json packages/nova-engine/package.json
COPY packages/nova-worker/package.json packages/nova-worker/package.json
COPY packages/nova-web/package.json packages/nova-web/package.json
# Root package.json overrides pin react / @types/react to a single version across workspaces
RUN npm ci
COPY packages/nova-shared/tsconfig.json packages/nova-shared/tsconfig.json
COPY packages/nova-shared/tsconfig.esm.json packages/nova-shared/tsconfig.esm.json
COPY packages/nova-shared/tsconfig.cjs.json packages/nova-shared/tsconfig.cjs.json
COPY packages/nova-shared/src packages/nova-shared/src
COPY packages/nova-web/ packages/nova-web/
ARG VITE_DEFAULT_LOCALE=en
ARG VITE_SUPPORTED_LOCALES=en,de,de-ch,fr,it
ARG VITE_LOCALE_STORAGE_KEY=nova_locale
ARG VITE_LOCALE_PREFERENCE_SCOPE=ui:locale
ARG VITE_HIDE_DEMO_LOGIN_CREDENTIALS=true
ENV VITE_DEFAULT_LOCALE=$VITE_DEFAULT_LOCALE \
    VITE_SUPPORTED_LOCALES=$VITE_SUPPORTED_LOCALES \
    VITE_LOCALE_STORAGE_KEY=$VITE_LOCALE_STORAGE_KEY \
    VITE_LOCALE_PREFERENCE_SCOPE=$VITE_LOCALE_PREFERENCE_SCOPE \
    VITE_HIDE_DEMO_LOGIN_CREDENTIALS=$VITE_HIDE_DEMO_LOGIN_CREDENTIALS
RUN npm run -w packages/nova-shared build && npm run -w packages/nova-web build

FROM caddy:2.11.9-builder-alpine AS caddy-build
COPY infra/caddy/rebuild-caddy.sh /tmp/rebuild-caddy.sh
RUN sh /tmp/rebuild-caddy.sh

FROM caddy:2.11.9-alpine
COPY --from=caddy-build /out/caddy /usr/bin/caddy
COPY --from=build /app/packages/nova-web/dist /srv
COPY packages/nova-web/Caddyfile /etc/caddy/Caddyfile
RUN apk upgrade --no-cache \
 && addgroup -g 1001 -S nova && adduser -S -u 1001 -G nova nova \
 && mkdir -p /data/caddy /config/caddy \
 && chown -R nova:nova /data /config /srv /etc/caddy \
 && chmod 755 /usr/bin/caddy
ENV XDG_DATA_HOME=/data XDG_CONFIG_HOME=/config
USER nova
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s \
  CMD wget -q --spider http://127.0.0.1:3000/ || exit 1
