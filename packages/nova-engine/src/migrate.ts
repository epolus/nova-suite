/* SPDX-License-Identifier: AGPL-3.0-only */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Client } from 'pg';
import { envSecret, postgresSslConfig, roleCanRunMigrations } from '@nova-suite/shared/node';
import {
  auditChecksums,
  listMigrationFiles,
  loadMigrationFilenames,
  migrationChecksum,
  migrationPath,
  pendingMigrations,
  type AppliedMigration,
} from './migrate/files';

const ADVISORY_LOCK_KEY = 872614001;
const SCHEMA_MIGRATIONS_MISSING = '42P01';

function env(name: string, fallback?: string): string {
  const value = process.env[name];
  if (value !== undefined && value !== '') return value;
  if (fallback !== undefined) return fallback;
  throw new Error(`${name} is required`);
}

function envInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function pgErrorCode(err: unknown): string | undefined {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    return String((err as { code: unknown }).code);
  }
  return undefined;
}

async function assertCanRunDdl(client: Client, user: string): Promise<void> {
  const result = await client.query<{
    rolsuper: boolean;
    rolbypassrls: boolean;
    rolcreaterole: boolean;
    is_definer_member: boolean;
  }>(
    `SELECT rolsuper, rolbypassrls, rolcreaterole,
            CASE
              WHEN EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nova_definer')
              THEN pg_has_role(current_user, 'nova_definer', 'MEMBER')
              ELSE false
            END AS is_definer_member
     FROM pg_roles WHERE rolname = current_user`,
  );
  const row = result.rows[0];
  if (!row) {
    throw new Error(`Connected database role "${user}" was not found in pg_roles`);
  }
  if (!roleCanRunMigrations(row)) {
    throw new Error(
      `Migration role "${user}" cannot run DDL. `
      + 'nova-migrate must connect as POSTGRES_USER (Compose superuser, managed admin, or nova_definer member), '
      + 'not POSTGRES_APP_USER.',
    );
  }
}

function definerSqlPath(migrationsDir: string): string {
  const configured = process.env.NOVA_DEFINER_SQL;
  if (configured) return configured;
  return join(dirname(migrationsDir), '05-managed-definer.sql');
}

async function applyDefinerSetup(client: Client, migrationsDir: string): Promise<void> {
  const sqlPath = definerSqlPath(migrationsDir);
  if (!existsSync(sqlPath)) return;
  await client.query(readFileSync(sqlPath, 'utf8'));
}

async function assumeDefinerRole(client: Client): Promise<void> {
  const exists = await client.query<{ exists: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nova_definer') AS exists`,
  );
  if (exists.rows[0]?.exists) {
    await client.query('SET ROLE nova_definer');
  }
}

async function latestSchemaVersion(client: Client): Promise<string | null> {
  try {
    const result = await client.query<{ version: string }>(
      'SELECT version FROM schema_migrations ORDER BY version DESC LIMIT 1',
    );
    return result.rows[0]?.version ?? null;
  } catch (err) {
    if (pgErrorCode(err) === SCHEMA_MIGRATIONS_MISSING) {
      throw new Error(
        'schema_migrations table is missing; this is not a Nova database. '
        + 'Empty Compose volumes are initialized by init.sql. Managed Postgres needs scripts/bootstrap_managed_postgres.sh first.',
        { cause: err },
      );
    }
    throw err;
  }
}

/**
 * Applied migrations are immutable: fix mistakes with a new migration. A file
 * edited after it was applied stops the run. After confirming the edit is
 * harmless (comments, formatting), re-record it via NOVA_MIGRATE_ACCEPT_CHECKSUMS.
 */
async function verifyAppliedChecksums(client: Client, sources: Map<string, string>): Promise<void> {
  await client.query('ALTER TABLE schema_migrations ADD COLUMN IF NOT EXISTS checksum text');
  const applied = await client.query<AppliedMigration>('SELECT version, checksum FROM schema_migrations');
  const fileChecksums = new Map([...sources].map(([version, sql]) => [version, migrationChecksum(sql)]));
  const accepted = new Set(
    (process.env.NOVA_MIGRATE_ACCEPT_CHECKSUMS ?? '').split(',').map((v) => v.trim()).filter(Boolean),
  );
  const audit = auditChecksums(applied.rows, fileChecksums, accepted);

  if (audit.mismatched.length > 0) {
    throw new Error(
      `Applied migration file(s) changed since they were applied: ${audit.mismatched.join(', ')}. `
      + 'Restore the original file and put the fix in a new migration. If the edit is cosmetic, '
      + 'set NOVA_MIGRATE_ACCEPT_CHECKSUMS to those versions for one run.',
    );
  }
  for (const version of audit.unrecorded) {
    await client.query(
      'UPDATE schema_migrations SET checksum = $2 WHERE version = $1',
      [version, fileChecksums.get(version)],
    );
  }
  if (audit.unrecorded.length > 0) {
    console.log(`[nova-migrate] Recorded checksums for ${audit.unrecorded.length} applied migration(s)`);
  }
}

export async function runMigrations(): Promise<void> {
  const user = env('POSTGRES_USER', 'nova_app');
  const migrationsDir = env('NOVA_MIGRATIONS_DIR', '/app/infra/postgres/migrations');
  const files = listMigrationFiles(loadMigrationFilenames(migrationsDir));

  const client = new Client({
    host: env('POSTGRES_HOST', 'localhost'),
    port: envInt('POSTGRES_PORT', 5432),
    database: env('POSTGRES_DB', 'nova'),
    user,
    password: envSecret('POSTGRES_PASSWORD', 'changeme'),
    ssl: postgresSslConfig(),
  });

  await client.connect();
  try {
    await assertCanRunDdl(client, user);
    await applyDefinerSetup(client, migrationsDir);
    await assumeDefinerRole(client);
    await client.query('SELECT pg_advisory_lock($1)', [ADVISORY_LOCK_KEY]);
    try {
      const currentVersion = await latestSchemaVersion(client);
      const sources = new Map(files.map((file) => [
        file.version,
        readFileSync(migrationPath(migrationsDir, file.filename), 'utf8'),
      ]));
      await verifyAppliedChecksums(client, sources);

      const pending = pendingMigrations(files, currentVersion);
      if (pending.length === 0) {
        await applyDefinerSetup(client, migrationsDir);
        console.log(`[nova-migrate] Schema is up to date (${currentVersion ?? 'empty ledger'})`);
        return;
      }

      for (const file of pending) {
        const sql = sources.get(file.version)!;
        console.log(`[nova-migrate] Applying ${file.filename}`);
        await client.query('BEGIN');
        try {
          await client.query(sql);
          await client.query(
            'INSERT INTO schema_migrations (version, name, checksum) VALUES ($1, $2, $3)',
            [file.version, file.name, migrationChecksum(sql)],
          );
          await client.query('COMMIT');
        } catch (err) {
          await client.query('ROLLBACK');
          throw err;
        }
      }

      const applied = pending.map((file) => file.version).join(', ');
      console.log(`[nova-migrate] Applied ${pending.length} migration(s): ${applied}`);
      await applyDefinerSetup(client, migrationsDir);
    } finally {
      await client.query('SELECT pg_advisory_unlock($1)', [ADVISORY_LOCK_KEY]);
    }
  } finally {
    await client.end();
  }
}

if (require.main === module) {
  runMigrations().catch((err) => {
    console.error('[nova-migrate] Failed', err);
    process.exit(1);
  });
}
