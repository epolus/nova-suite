/* SPDX-License-Identifier: AGPL-3.0-only */
import {
  assertRuntimeRoleCannotBypassRls as assertRoleCannotBypassRls,
  checkSchemaCompatibility as checkSchema,
  type SchemaCompatibilityCheck,
} from '@nova-suite/shared/node';
import { Pool, PoolClient } from 'pg';
import { config } from './config';

function postgresSsl(): { rejectUnauthorized: boolean } | undefined {
  if (!config.db.sslMode || config.db.sslMode === 'disable') return undefined;
  return { rejectUnauthorized: config.db.sslMode === 'verify-full' || config.db.sslMode === 'verify-ca' };
}

const pool = new Pool({
  host: config.db.host,
  port: config.db.port,
  database: config.db.database,
  user: config.db.user,
  password: config.db.password,
  ssl: postgresSsl(),
  max: config.db.poolMax,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
  statement_timeout: config.db.statementTimeoutMs,
  idle_in_transaction_session_timeout: 300_000,
});

pool.on('error', (err) => {
  console.error('[nova-worker] Unexpected database pool error:', err);
});

export async function query<T extends Record<string, unknown> = Record<string, unknown>>(
  text: string,
  params?: unknown[],
): Promise<T[]> {
  const result = await pool.query<T>(text, params);
  return result.rows;
}

export async function withTenantContext<T>(
  tenantId: string,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query(
      `SELECT set_config('app.current_tenant_id', $1::text, false),
              set_config('app.current_user_id', '00000000-0000-0000-0000-000000000000', false),
              set_config('app.current_user_roles', 'system', false),
              set_config('app.is_system_worker', 'true', false)`,
      [tenantId],
    );
    return await fn(client);
  } finally {
    let resetError: Error | undefined;
    try {
      await client.query(
        `SELECT set_config('app.current_tenant_id', '', false),
                set_config('app.current_user_id', '', false),
                set_config('app.current_user_roles', '', false),
                set_config('app.is_system_worker', 'false', false)`,
      );
    } catch (err) {
      // Never return a connection that may still carry this tenant's context.
      resetError = err instanceof Error ? err : new Error(String(err));
    }
    client.release(resetError);
  }
}

export async function listTenants(): Promise<Array<{ id: string }>> {
  return withTenantContext('00000000-0000-0000-0000-000000000000', async (client) => {
    const result = await client.query<{ id: string }>('SELECT id FROM tenants');
    return result.rows;
  });
}

export function assertRuntimeRoleCannotBypassRls(): Promise<void> {
  return assertRoleCannotBypassRls(pool, config.db.user);
}

export function checkSchemaCompatibility(expectedVersion: string): Promise<SchemaCompatibilityCheck> {
  return checkSchema(pool, expectedVersion, undefined, config.db.minSchemaVersion);
}

export async function shutdown(): Promise<void> {
  await pool.end();
}

export async function heartbeat(workerName: string): Promise<void> {
  await pool.query(
    `INSERT INTO worker_heartbeats (worker_name, last_seen_at)
     VALUES ($1, now())
     ON CONFLICT (worker_name)
     DO UPDATE SET last_seen_at = EXCLUDED.last_seen_at`,
    [workerName],
  );
}
