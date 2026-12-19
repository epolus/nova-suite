# Operations Runbook

This runbook covers production backup/restore and secret rotation validation for Nova Suite.

## 0. Runtime database role (RLS)

`nova-engine` and `nova-worker` must connect as `nova_runtime` (`POSTGRES_APP_USER`), not as the Postgres bootstrap superuser (`POSTGRES_USER`). Superusers silently bypass `FORCE ROW LEVEL SECURITY`.

- Created on first Postgres init by `infra/postgres/00-runtime-role.sh` and `04-runtime-grants.sql`.
- Both processes exit on boot if the connected role is superuser or `BYPASSRLS`.

## 0.1 Schema migrations

`nova-migrate` is a one-shot Compose service. It connects as `POSTGRES_USER` (`nova_app`) and applies pending files from `infra/postgres/migrations/`. API and worker must not run DDL.

- Engine and worker wait until this job exits 0 (`service_completed_successfully`).
- Expected schema is `DB_SCHEMA_VERSION` (currently `v00.01.58`). `DB_MIN_SCHEMA_VERSION` (default `v00.01.53`) is the oldest schema accepted during a rolling upgrade.
- Temporal uses `TEMPORAL_DB_USER` rather than the bootstrap superuser. The `temporal-role` service creates that role before Temporal starts.
- A missing `schema_migrations` table is a hard failure, not a repair case.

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
- The uploads archive covers files under `UPLOAD_DIR`. Attachments stored in S3-compatible object storage need a separate bucket backup.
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
  - Run `node scripts/rotate_credentials_master_key.mjs` as `POSTGRES_USER` so every `tenant_credentials` row is rewritten with the new key.
  - Apply the new value to API and worker, then restart both services.
- Rotate `CATALOG_AUTOMATION_SHARED_KEY` by applying the same value to API and worker, then restart both services.
- Do not change `CREDENTIALS_MASTER_KEY` before the re-encryption script finishes. Existing ciphertext cannot be decrypted with a different key.

### Validate after rotation
- Run:
  - `./scripts/verify_secret_rotation.sh`
- The script verifies required secrets are present and not weak defaults.

