# ─── Nova Proxy – edge reverse proxy with the Nova routing table baked in ───
# Published so deployments can pull the stack without cloning the repository.
# Override /etc/caddy/Caddyfile to customize routing or add a domain for auto-TLS.
# Listens on high ports so the process can run as a non-root user. Host mappings
# publish 80 and 443 onto 8080 and 8443.
FROM caddy:2.11.9-builder-alpine AS caddy-build
COPY infra/caddy/rebuild-caddy.sh /tmp/rebuild-caddy.sh
RUN sh /tmp/rebuild-caddy.sh

FROM caddy:2.11.9-alpine
COPY --from=caddy-build /out/caddy /usr/bin/caddy
COPY infra/caddy/Caddyfile /etc/caddy/Caddyfile

RUN apk upgrade --no-cache \
 && addgroup -g 1001 -S nova && adduser -S -u 1001 -G nova nova \
 && mkdir -p /data/caddy /config/caddy \
 && chown -R nova:nova /data /config /etc/caddy \
 && chmod 755 /usr/bin/caddy
ENV XDG_DATA_HOME=/data XDG_CONFIG_HOME=/config
USER nova

EXPOSE 8080 8443
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s \
  CMD wget -q --spider http://127.0.0.1:8080/health || exit 1
