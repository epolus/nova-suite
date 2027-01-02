# Operations Runbook

This runbook covers production backup/restore and secret rotation validation for Nova Suite.

## 0. Runtime database role (RLS)

`nova-engine` and `nova-worker` must connect as `nova_runtime` (`POSTGRES_APP_USER`), not as the Postgres bootstrap superuser (`POSTGRES_USER`). Superusers silently bypass `FORCE ROW LEVEL SECURITY`.

- Created on first Postgres init by `infra/postgres/00-runtime-role.sh` and `04-runtime-grants.sql`.
- Both processes exit on boot if the connected role is superuser or `BYPASSRLS`.

## 0.1 Schema migrations

`nova-migrate` is a one-shot Compose service. It connects as `POSTGRES_USER` (`nova_app`) and applies pending files from `infra/postgres/migrations/`. API and worker must not run DDL.

- Engine and worker wait until this job exits 0 (`service_completed_successfully`).
- Expected schema is `DB_SCHEMA_VERSION` (currently `v00.01.71`). `DB_MIN_SCHEMA_VERSION` (default `v00.01.53`) is the oldest schema accepted during a rolling upgrade.
- Temporal uses `TEMPORAL_DB_USER` rather than the bootstrap superuser. The `temporal-role` service creates that role and the `temporal` / `temporal_visibility` databases before the schema job runs.
- An existing Temporal volume must be upgraded with `./scripts/upgrade_temporal.sh` before `docker compose up`. The schema check refuses a database that is older than the pinned server. See [Temporal server upgrade](#4-temporal-server-upgrade).
- A missing `schema_migrations` table is a hard failure, not a repair case. Managed Postgres (RDS, Azure Flexible Server) never runs `docker-entrypoint-initdb.d`; apply `scripts/bootstrap_managed_postgres.sh` once before the first migrate. Details: [CLOUD.md](./CLOUD.md).

## 1. Database Backup

- Create a full logical backup with:
  - `./scripts/backup_postgres.sh`
- Optional custom values:
  - `POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`
  - `BACKUP_DIR` (default: `./backups`)
- Output format:
  - directory `nova_YYYYMMDD_HHMMSS/` containing `globals.sql` (roles and grants),
    `nova.dump` (custom format), Temporal dumps when those databases exist,
    `uploads.tar.gz`, and a `keys/` directory plus `KEY_BACKUP.txt`.
- Also set `UPLOAD_DIR` and `SECRETS_DIR` when those paths are not the defaults.
- The uploads archive covers files under `UPLOAD_DIR`. Objects in S3 or Azure Blob need a separate bucket or container backup.
- When `nova_definer` exists, the dump session sets `role=nova_definer` so `FORCE ROW LEVEL SECURITY` tables are readable without a customer superuser.
- Keep the backup directory offline. It can contain JWT private keys and `CREDENTIALS_MASTER_KEY`.

## 2. Restore Drill

- Restore into a non-production environment first:
  - `./scripts/restore_postgres.sh /path/to/nova_YYYYMMDD_HHMMSS`
  - Legacy `.sql.gz` dumps from earlier releases are still accepted.
- Verify:
  - login works for local and SSO users
  - core entities load (`incidents`, `requests`, `changes`, `problems`, `configuration_items`)
  - worker heartbeat appears in `/health` after worker startup
  - Temporal workflows resume against the restored `temporal` and `temporal_visibility` databases
  - attachments under `UPLOAD_DIR` are present after the uploads archive is restored

## 3. Secret Rotation

### JWT signing keys (RS256)
- Generate a new RSA key pair (`./scripts/generate-jwt-keys.sh`, or openssl).
- Roll out `JWT_PRIVATE_KEY`/`JWT_PUBLIC_KEY` (or `*_PATH`) on API nodes.
- Restart API instances with rolling strategy.
- Existing sessions are expected to require re-authentication.

### Credentials and automation shared keys
- Rotate `CREDENTIALS_MASTER_KEY` only after re-encrypting stored secrets:
  - Keep the current key available as `OLD_CREDENTIALS_MASTER_KEY`.
  - Set `CREDENTIALS_MASTER_KEY` to the replacement value.
  - Run `node scripts/rotate_credentials_master_key.mjs` as `POSTGRES_USER` so every `tenant_credentials` row, LDAP bind password, and TOTP secret is rewritten with the new key.
  - Apply the new value to API and worker, then restart both services.
- Rotate `CATALOG_AUTOMATION_SHARED_KEY` by applying the same value to API and worker, then restart both services.
- Do not change `CREDENTIALS_MASTER_KEY` before the re-encryption script finishes. Existing ciphertext cannot be decrypted with a different key.

### Validate after rotation
- Run:
  - `./scripts/verify_secret_rotation.sh`
- The script verifies required secrets are present and not weak defaults.

## 4. Temporal server upgrade

Compose runs `temporalio/server:1.33.0`, `temporalio/admin-tools:1.33.0`, and `temporalio/ui:2.61.0`. `temporalio/auto-setup` is no longer used.

Fresh volumes do not need a manual upgrade. `temporal-schema` creates the current schema, then the server starts.

Existing volumes that still have the 1.24 schema must walk one minor version at a time:

`1.25.2` → `1.26.3` → `1.27.4` → `1.28.4` → `1.29.7` → `1.30.10` → `1.31.7` → `1.32.4` → `1.33.0`

1. Keep Postgres running.
2. Run `./scripts/upgrade_temporal.sh`. For the deployment Compose file, set `COMPOSE_FILE=docker-compose.deploy.yml`.
3. The script stops the worker and Temporal, dumps `temporal` and `temporal_visibility` under `backups/`, updates both schemas, and starts each server version in turn.
4. Crossing 1.30 and 1.31 rebuilds the PostgreSQL visibility table. Leave that step running until it finishes. The script checks for free disk space of about twice the visibility database size.
5. Do not change `NUM_HISTORY_SHARDS`. This stack was created with 4 shards.
6. If the script stops, fix the error and run it again. It resumes from `.temporal-upgrade-state`. After the first schema update, restore the dump from step 3 to go back; do not start the old 1.24 server on a newer schema.

Confirm the result:

```bash
docker compose exec temporal-admin-tools temporal operator cluster system
```

The server version should be `1.33.0`, and the worker heartbeat in `/health` should recover after the stack is back up.

