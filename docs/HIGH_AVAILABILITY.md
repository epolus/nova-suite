# Nova Suite — High Availability Deployment

## Overview

Supported deployment paths, in preferred order:

1. **`docker-compose.deploy.yml`** — production-oriented single host (or one VM) using published images. This is what the project ships and tests against.
2. **Docker Swarm** — multi-node HA built on the same images and env contract as the deploy compose file.
3. **Kubernetes** — enterprise HA; manifests below are a starting template, not a full chart.

Use `docs/ENVIRONMENT.md` as the source of truth for environment variables. Keep Swarm/Kubernetes secrets aligned with `.env.deploy.example`.

## What Compose Actually Deploys

| Service | Image (default) | Notes |
|---------|-----------------|-------|
| `postgres` | `epolus/nova-suite:postgres-<tag>` | Schema, RLS, and `nova_runtime` role baked in |
| `temporal-role` | `epolus/nova-suite:postgres-<tag>` | One-shot creation of the non-superuser Temporal database role |
| `temporal-schema-check` | `epolus/nova-suite:postgres-<tag>` | Refuses to start Temporal when an existing schema is behind the pinned server |
| `temporal-schema` | `temporalio/admin-tools:1.33.0` | Creates or updates the Temporal PostgreSQL schemas |
| `nova-keygen` | `epolus/nova-suite:engine-<tag>` | One-shot JWT key generation into `nova_secrets` |
| `nova-migrate` | `epolus/nova-suite:engine-<tag>` | One-shot migrator (bootstrap DB role) |
| `nova-engine` | `epolus/nova-suite:engine-<tag>` | API; uses `nova_runtime` |
| `nova-worker` | `epolus/nova-suite:worker-<tag>` | Temporal worker |
| `nova-web` | `epolus/nova-suite:web-<tag>` | SPA |
| `caddy` | `epolus/nova-suite:proxy-<tag>` | Edge proxy; set `NOVA_SITE_ADDRESS` for TLS |
| `temporal` | `temporalio/server:1.33.0` | Workflow engine |
| `temporal-namespace` | `temporalio/admin-tools:1.33.0` | Registers the default namespace on first boot |
| `temporal-admin-tools` | `temporalio/admin-tools:1.33.0` | CLI container for namespace and cluster commands |
| `temporal-ui` | `temporalio/ui:2.61.0` | Bound to `127.0.0.1` only (no auth) |

Required secrets (compose fails fast without them): `POSTGRES_PASSWORD`, `CREDENTIALS_MASTER_KEY`, `CATALOG_AUTOMATION_SHARED_KEY`.

Pin `NOVA_TAG` to a release (for example `0.1.9`) for anything beyond a trial. Match `DB_SCHEMA_VERSION` to the highest migration shipped with that tag.

Local development uses `docker-compose.yml` (build from source). Published ports bind to `HOST_BIND_IP` (default `127.0.0.1`). Set `HOST_BIND_IP=0.0.0.0` for LAN access. Generate secrets with `./scripts/setup.sh` before `docker compose up`.

### Resource limits

`docker-compose.deploy.yml` sets `deploy.resources` limits/reservations for Postgres, engine, worker, web, Temporal, and Caddy. Adjust them for your host; Swarm honors the same keys when you convert the file into a stack.

### TLS at the edge

- Default: `NOVA_SITE_ADDRESS=:8080` (HTTP). The published proxy runs as a non-root user and listens on `8080` and `8443`. Compose maps host ports `80` and `443` onto those ports.
- Public HTTPS: terminate TLS in front of the proxy, or set `NOVA_SITE_ADDRESS` to a hostname that listens on `8443`.
- The proxy Caddyfile also sends `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, and `Cross-Origin-Opener-Policy`. HSTS is added only on HTTPS responses.
- Multiple API replicas should share attachment storage. Set the S3 variables in [ENVIRONMENT.md](./ENVIRONMENT.md), and enable Redis so rate-limit counters are shared across replicas.

## Docker Swarm Deployment

### Prerequisites

- 3+ nodes (1 manager, 2+ workers)
- Docker Engine with Swarm mode enabled
- Shared storage for PostgreSQL (NFS or cloud volume), or a managed Postgres instead of the in-stack service

### Initialize Swarm

```bash
# On the manager node
docker swarm init --advertise-addr <manager-ip>

# On worker nodes (use the token from init output)
docker swarm join --token <token> <manager-ip>:2377
```

### Deploy Stack

Adapt `docker-compose.deploy.yml` into a stack file: keep the same image tags and required secrets, add `deploy.replicas` / placement as needed. Example sketch:

```yaml
# docker-stack.yml — illustrative; keep env/secrets in sync with .env.deploy.example
version: "3.9"

services:
  postgres:
    image: epolus/nova-suite:postgres-0.1.9
    deploy:
      replicas: 1
      placement:
        constraints: [node.role == manager]
      restart_policy:
        condition: on-failure
        delay: 5s
      resources:
        limits:
          cpus: "2.0"
          memory: 2G
    environment:
      POSTGRES_DB: nova
      POSTGRES_USER: nova_app
      POSTGRES_APP_USER: nova_runtime
      POSTGRES_PASSWORD_FILE: /run/secrets/pg_password
    volumes:
      - pg_data:/var/lib/postgresql
    secrets:
      - pg_password

  nova-engine:
    image: epolus/nova-suite:engine-0.1.9
    deploy:
      replicas: 3
      update_config:
        parallelism: 1
        delay: 30s
        failure_action: rollback
      restart_policy:
        condition: on-failure
      resources:
        limits:
          cpus: "1.0"
          memory: 1G
    environment:
      POSTGRES_HOST: postgres
      POSTGRES_APP_USER: nova_runtime
      DB_SCHEMA_VERSION: v00.01.67
      JWT_PRIVATE_KEY_PATH: /run/secrets/jwt_private_key
      JWT_PUBLIC_KEY_PATH: /run/secrets/jwt_public_key
      CREDENTIALS_MASTER_KEY_FILE: /run/secrets/credentials_master_key
      CATALOG_AUTOMATION_SHARED_KEY_FILE: /run/secrets/catalog_automation_shared_key
      TEMPORAL_ADDRESS: temporal:7233
    secrets:
      - jwt_private_key
      - jwt_public_key
      - credentials_master_key
      - catalog_automation_shared_key

  nova-worker:
    image: epolus/nova-suite:worker-0.1.9
    deploy:
      replicas: 2

  nova-web:
    image: epolus/nova-suite:web-0.1.9
    deploy:
      replicas: 2

  caddy:
    image: epolus/nova-suite:proxy-0.1.9
    deploy:
      replicas: 2
      placement:
        max_replicas_per_node: 1
    environment:
      NOVA_SITE_ADDRESS: ":8080"
    ports:
      - "80:8080"
      - "443:8443"

secrets:
  pg_password:
    external: true
  jwt_private_key:
    external: true
  jwt_public_key:
    external: true
  credentials_master_key:
    external: true
  catalog_automation_shared_key:
    external: true

volumes:
  pg_data:
    driver: local
```

```bash
# Create secrets
echo "your-strong-password" | docker secret create pg_password -
docker secret create jwt_private_key ./secrets/jwt-private.pem
docker secret create jwt_public_key ./secrets/jwt-public.pem
openssl rand -hex 24 | docker secret create credentials_master_key -
openssl rand -hex 24 | docker secret create catalog_automation_shared_key -

# Deploy
docker stack deploy -c docker-stack.yml nova
```

### Scaling

```bash
docker service scale nova_nova-engine=5
docker service ls
docker service ps nova_nova-engine
```

Also run `nova-migrate` (and Temporal) as part of the stack or as one-shot services before scaling the API — same order as `docker-compose.deploy.yml`.

## Kubernetes Deployment

### Namespace and Secrets

```yaml
apiVersion: v1
kind: Namespace
metadata:
  name: nova-suite
---
apiVersion: v1
kind: Secret
metadata:
  name: nova-secrets
  namespace: nova-suite
type: Opaque
stringData:
  POSTGRES_PASSWORD: "your-strong-password"
  CREDENTIALS_MASTER_KEY: "replace-with-openssl-rand-hex-24"
  CATALOG_AUTOMATION_SHARED_KEY: "replace-with-openssl-rand-hex-24"
  JWT_PRIVATE_KEY: |
    -----BEGIN PRIVATE KEY-----
    ...
    -----END PRIVATE KEY-----
  JWT_PUBLIC_KEY: |
    -----BEGIN PUBLIC KEY-----
    ...
    -----END PUBLIC KEY-----
```

### PostgreSQL StatefulSet

Prefer a managed Postgres in production. If you self-host, start from:

```yaml
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: postgres
  namespace: nova-suite
spec:
  serviceName: postgres
  replicas: 1
  selector:
    matchLabels:
      app: postgres
  template:
    metadata:
      labels:
        app: postgres
    spec:
      containers:
        - name: postgres
          image: epolus/nova-suite:postgres-0.1.9
          ports:
            - containerPort: 5432
          env:
            - name: POSTGRES_DB
              value: nova
            - name: POSTGRES_USER
              value: nova_app
            - name: POSTGRES_APP_USER
              value: nova_runtime
            - name: POSTGRES_PASSWORD
              valueFrom:
                secretKeyRef:
                  name: nova-secrets
                  key: POSTGRES_PASSWORD
          volumeMounts:
            - name: pg-data
              mountPath: /var/lib/postgresql
          readinessProbe:
            exec:
              command: ["pg_isready", "-U", "nova_app", "-d", "nova"]
            initialDelaySeconds: 5
            periodSeconds: 10
  volumeClaimTemplates:
    - metadata:
        name: pg-data
      spec:
        accessModes: ["ReadWriteOnce"]
        resources:
          requests:
            storage: 20Gi
```

### Nova Engine Deployment

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: nova-engine
  namespace: nova-suite
spec:
  replicas: 3
  strategy:
    type: RollingUpdate
    rollingUpdate:
      maxUnavailable: 1
      maxSurge: 1
  selector:
    matchLabels:
      app: nova-engine
  template:
    metadata:
      labels:
        app: nova-engine
    spec:
      containers:
        - name: nova-engine
          image: epolus/nova-suite:engine-0.1.9
          ports:
            - containerPort: 4000
          env:
            - name: POSTGRES_HOST
              value: postgres
            - name: POSTGRES_APP_USER
              value: nova_runtime
            - name: POSTGRES_APP_PASSWORD
              valueFrom:
                secretKeyRef:
                  name: nova-secrets
                  key: POSTGRES_PASSWORD
            - name: DB_SCHEMA_VERSION
              value: v00.01.67
            - name: CREDENTIALS_MASTER_KEY
              valueFrom:
                secretKeyRef:
                  name: nova-secrets
                  key: CREDENTIALS_MASTER_KEY
            - name: CATALOG_AUTOMATION_SHARED_KEY
              valueFrom:
                secretKeyRef:
                  name: nova-secrets
                  key: CATALOG_AUTOMATION_SHARED_KEY
            - name: JWT_PRIVATE_KEY
              valueFrom:
                secretKeyRef:
                  name: nova-secrets
                  key: JWT_PRIVATE_KEY
            - name: JWT_PUBLIC_KEY
              valueFrom:
                secretKeyRef:
                  name: nova-secrets
                  key: JWT_PUBLIC_KEY
            - name: TEMPORAL_ADDRESS
              value: temporal:7233
          readinessProbe:
            httpGet:
              path: /health
              port: 4000
            initialDelaySeconds: 10
            periodSeconds: 5
          livenessProbe:
            httpGet:
              path: /health
              port: 4000
            initialDelaySeconds: 30
            periodSeconds: 10
          resources:
            requests:
              memory: "256Mi"
              cpu: "250m"
            limits:
              memory: "1Gi"
              cpu: "1"
---
apiVersion: v1
kind: Service
metadata:
  name: nova-engine
  namespace: nova-suite
spec:
  selector:
    app: nova-engine
  ports:
    - port: 4000
      targetPort: 4000
```

Terminate TLS at Ingress (or a Caddy/`epolus/nova-suite:proxy-*` Deployment) and route `/api/*`, `/health`, `/docs*` to `nova-engine` and everything else to `nova-web`. Do not expose Temporal UI on a public Ingress.

### Horizontal Pod Autoscaler

```yaml
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: nova-engine-hpa
  namespace: nova-suite
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: nova-engine
  minReplicas: 3
  maxReplicas: 10
  metrics:
    - type: Resource
      resource:
        name: cpu
        target:
          type: Utilization
          averageUtilization: 70
```

## Database HA

For production, replace the single PostgreSQL instance with:

1. **Managed Service**: AWS RDS, Google Cloud SQL, Azure Database for PostgreSQL
2. **Self-Managed**: Patroni + pgBouncer for automatic failover

Managed services are recommended for most teams — they handle backups, failover, and scaling automatically. Point `POSTGRES_HOST` / credentials at the external database and keep using `nova_runtime` for the API and worker. Bootstrap managed Postgres with `scripts/bootstrap_managed_postgres.sh` before `nova-migrate`; see [CLOUD.md](./CLOUD.md).

## Monitoring

Recommended stack:

- **Prometheus** — Metrics collection
- **Grafana** — Dashboards and alerting
- **Loki** — Log aggregation (pairs with pino structured logs)

Key metrics to monitor:

- API response times (p50, p95, p99)
- Database connection pool utilization
- SLA breach rate
- Active incident count by priority
- Request queue depth
