# Nova Suite on Azure or AWS

Nova Suite ships as a Compose stack. Two landing depths are supported.

## Path A — lift-and-shift VM

One EC2 or Azure VM running Docker and `docker-compose.deploy.yml`. Postgres and Temporal stay in containers. 

1. Provision a VM with a persistent disk large enough for `pg_data`, `uploads_data`, `nova_secrets`, and Caddy data.
2. Install Docker Engine and the Compose plugin.
3. Copy `.env.deploy.example` to `.env`, pin `NOVA_TAG`, and generate the three required secrets.
4. Restrict the security group or NSG to 80/443. Keep 5432, 7233, and Temporal UI private.
5. Point DNS at the VM. Terminate TLS in Caddy (`NOVA_SITE_ADDRESS=itsm.example.com`) or on an ALB / Application Gateway with `NOVA_SITE_ADDRESS=:8080` and `TRUST_PROXY=1`.
6. Allow outbound SMTP, IMAP, OIDC, Slack, Teams, and Intune as needed.
7. Back up Postgres, uploads, and JWT / `CREDENTIALS_MASTER_KEY` as in [OPERATIONS_RUNBOOK.md](./OPERATIONS_RUNBOOK.md).

This path does not provide managed failover, multi-AZ databases, or independent API scaling.

## Path B — managed services

Use managed Postgres, object storage, Redis, and a secret store. Compute can stay on Compose VMs or move to ECS/Fargate, EKS, Azure Container Apps, or AKS.

| Concern | AWS | Azure |
|---------|-----|-------|
| Postgres 18 | RDS PostgreSQL | Azure Database for PostgreSQL Flexible Server |
| Cache | ElastiCache for Redis | Azure Cache for Redis |
| Objects | Amazon S3 | Azure Blob Storage |
| Secrets | Secrets Manager | Key Vault |
| Compute | ECS/Fargate or EKS | Container Apps or AKS |
| Edge | ALB / CloudFront | Application Gateway / Front Door |
| Mail | SES SMTP | Azure Communication Services SMTP |
| Identity | Entra ID or another OIDC IdP | Entra ID |
| Workflows | Self-hosted Temporal or Temporal Cloud | Self-hosted Temporal or Temporal Cloud (preview) |

Published images remain `epolus/nova-suite` with `engine-`, `web-`, `worker-`, `postgres-`, and `proxy-` tags. The worker image needs glibc (`node:24-slim`) and about 40 seconds to drain.

Starter IaC lives in [`infra/aws`](../infra/aws) (Terraform) and [`infra/azure`](../infra/azure) (Bicep). Review and tighten networking before apply.

### Managed Postgres bootstrap

RDS and Flexible Server never run `docker-entrypoint-initdb.d`. The managed admin is not a real superuser.

1. Create database `nova` and enable TLS.
2. Parameter group / server parameters: `shared_preload_libraries=pg_stat_statements`. On Azure, allow-list `UUID-OSSP`, `PGCRYPTO`, `PG_TRGM`, and `PG_STAT_STATEMENTS`.
3. Run the bootstrap job from a host that can reach Postgres and has `psql`:

```bash
export POSTGRES_HOST=...
export POSTGRES_USER=...          # managed admin
export POSTGRES_PASSWORD=...
export POSTGRES_APP_PASSWORD=...
export POSTGRES_SSLMODE=require
./scripts/bootstrap_managed_postgres.sh
```

The script creates `nova_runtime` and `temporal`, applies `init.sql`, `rls.sql`, `04-runtime-grants.sql`, and `05-managed-definer.sql`, then creates `temporal` and `temporal_visibility` when `NOVA_BOOTSTRAP_TEMPORAL=true` (default).

4. Run `nova-migrate` as `POSTGRES_USER`. The migrator accepts a Compose superuser, a managed admin (`CREATEROLE`), or a `nova_definer` member. It re-applies the definer setup after migrations.
5. Point engine and worker at `POSTGRES_APP_USER=nova_runtime`. Both processes still refuse to start if the runtime role can bypass RLS.

`nova_definer` owns SECURITY DEFINER login and session helpers and is allowed through `FORCE ROW LEVEL SECURITY` by policy. That keeps pre-auth lookups working without `BYPASSRLS`, which RDS cannot grant to customers.

Set `POSTGRES_SSLMODE=require` at minimum. `verify-full` needs the cloud CA bundle in `POSTGRES_SSL_CA_PATH`.

Logical dumps use `scripts/backup_postgres.sh`. When `nova_definer` exists, the dump session assumes that role so RLS-forced tables are included. Prefer automated RDS / Flexible Server snapshots for the managed database itself.

### Object storage

Attachments, tenant logos, catalog pictures, and config-package pictures share the object-store module. Worker retention jobs delete the same keys.

- **S3:** set `S3_BUCKET` and `S3_REGION`. `S3_ENDPOINT=https://s3.<region>.amazonaws.com` is optional. Leave access keys empty to use the task role or instance profile.
- **Azure Blob:** set `AZURE_STORAGE_CONTAINER` and either `AZURE_STORAGE_CONNECTION_STRING`, `AZURE_STORAGE_ACCOUNT` + `AZURE_STORAGE_KEY`, or `AZURE_STORAGE_ACCOUNT` with a managed identity (`DefaultAzureCredential`).

Until every replica can reach the same bucket, keep a shared filesystem for `UPLOAD_DIR` (EFS or Azure Files). Compose still mounts `uploads_data` for the local fallback.

### Temporal

Self-hosted Temporal can keep using the managed Postgres `temporal` and `temporal_visibility` databases. Keep `NUM_HISTORY_SHARDS=4`, run the schema jobs, and keep `7233` and Temporal UI off the public load balancer.

Temporal Cloud needs TLS:

```bash
TEMPORAL_ADDRESS=<namespace>.<account>.tmprl.cloud:7233
TEMPORAL_NAMESPACE=<namespace>
TEMPORAL_TLS=true
TEMPORAL_API_KEY=...
```

mTLS uses `TEMPORAL_TLS_CERT_PATH` and `TEMPORAL_TLS_KEY_PATH` instead of the API key.

### Redis, secrets, and replicas

Enable Redis before running more than one API replica. Rate limits, the settings cache, and OIDC one-time state are process-local without it. Browser sessions live in Postgres (`user_sessions`), so login itself does not need sticky sessions.

Inject secrets from Secrets Manager or Key Vault. Engine and worker read `NAME` or `NAME_FILE`. JWT keys must be the same PEM pair on every replica; do not generate a fresh pair per task disk.

Connection pools default to 20 (engine) + 15 (worker) per replica. Stay under the managed `max_connections`, or put RDS Proxy / Flexible Server built-in PgBouncer in front.

### Edge, health, and mail

Keep the SPA and `/api` on one public host, or set `TRUSTED_ORIGINS`. Raise the load-balancer idle timeout for AI `text/event-stream` responses.

Caddy publishes `/health`, `/livez`, and `/readyz`. Probe `/readyz` or `/health`. Temporal UI stays private.

Outbound mail can use SES or Azure SMTP. Inbound IMAP still runs in the worker. Private VPC mailbox hosts must be listed in `NOVA_PRIVATE_HOST_ALLOWLIST`.

Worker callbacks use `NOVA_ENGINE_URL` (Compose default `http://nova-engine:4000`).

### Deploy sequence for managed cloud

1. Apply IaC or create the managed services by hand.
2. Store secrets.
3. Run `scripts/bootstrap_managed_postgres.sh`.
4. Run Temporal schema setup against the managed databases, or configure Temporal Cloud.
5. Run `nova-migrate` once.
6. Start engine, worker, web, and the edge proxy.
7. Scrape `/metrics` and ship pino logs to CloudWatch or Azure Monitor.

AGPL-3.0 still applies if the hosted service is offered to others.

### Compose overlay

`docker-compose.cloud.yml` points migrate, engine, and worker at managed hosts. Example:

```bash
docker compose -f docker-compose.deploy.yml -f docker-compose.cloud.yml --env-file .env.cloud up
```

Fill `.env.cloud` from [`.env.cloud.example`](../.env.cloud.example). The overlay expects `POSTGRES_HOST`, `REDIS_URL`, and `TEMPORAL_ADDRESS` to be set.
