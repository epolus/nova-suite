/* SPDX-License-Identifier: AGPL-3.0-only */
// ─── Nova Suite – Database Wrapper ───
// Thin wrapper around pg.Pool with tenant-context helpers.

import { AsyncLocalStorage } from 'node:async_hooks';
import {
  assertRuntimeRoleCannotBypassRls as assertRoleCannotBypassRls,
  checkSchemaCompatibility as checkSchema,
  type SchemaCompatibilityCheck,
} from '@nova-suite/shared/node';
import { Pool, PoolClient, QueryResult } from 'pg';
import { config } from '../config';
import { logger } from '../logger';

type TenantClientStore = { client: PoolClient };
const tenantAls = new AsyncLocalStorage<TenantClientStore>();

export const CLEAR_TENANT_CONTEXT_SQL = `SELECT set_config('app.current_tenant_id', '', false),
            set_config('app.current_user_id', '', false),
            set_config('app.current_user_roles', '', false),
            set_config('app.is_system_worker', 'false', false)`;

const SYSTEM_USER_ID = '00000000-0000-0000-0000-000000000000';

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
  idle_in_transaction_session_timeout: config.db.idleInTransactionTimeoutMs,
});

pool.on('error', (err) => {
  logger.error({ err }, 'Unexpected database pool error');
});

// ─── Public API ───

function activeQueryable(): Pool | PoolClient {
  return tenantAls.getStore()?.client ?? pool;
}

/** Run a single parameterized query. Uses the request-scoped client when set. */
export async function query<T extends Record<string, unknown> = Record<string, unknown>>(
  text: string,
  params?: unknown[],
): Promise<QueryResult<T>> {
  const start = Date.now();
  const result = await activeQueryable().query<T>(text, params);
  const duration = Date.now() - start;
  logger.debug({ query: text.slice(0, 80), duration, rows: result.rowCount }, 'db.query');
  return result;
}

/** Get a single row or null. */
export async function getOne<T extends Record<string, unknown> = Record<string, unknown>>(
  text: string,
  params?: unknown[],
): Promise<T | null> {
  const result = await query<T>(text, params);
  return result.rows[0] ?? null;
}

/** Get multiple rows. */
export async function getMany<T extends Record<string, unknown> = Record<string, unknown>>(
  text: string,
  params?: unknown[],
): Promise<T[]> {
  const result = await query<T>(text, params);
  return result.rows;
}

/** Set the tenant context for RLS before running queries in a request. */
export async function setTenantContext(
  client: PoolClient,
  tenantId: string,
  userId: string,
  userRoles: string,
  options?: { isSystemWorker?: boolean; local?: boolean },
): Promise<void> {
  const isSystemWorker =
    options?.isSystemWorker ?? (userId === SYSTEM_USER_ID && userRoles.trim() === 'system');
  const sanitizedRoles = isSystemWorker
    ? userRoles
    : userRoles
        .split(',')
        .map((r) => r.trim())
        .filter((r) => r.length > 0 && r.toLowerCase() !== 'system')
        .join(',');
  const isLocal = options?.local === true;
  await client.query(
    `SELECT set_config('app.current_tenant_id', $1, $5),
            set_config('app.current_user_id', $2, $5),
            set_config('app.current_user_roles', $3, $5),
            set_config('app.is_system_worker', $4, $5)`,
    [tenantId, userId, sanitizedRoles, isSystemWorker ? 'true' : 'false', isLocal],
  );
}

export async function clearTenantContext(client: PoolClient): Promise<void> {
  await client.query(CLEAR_TENANT_CONTEXT_SQL);
}

/**
 * Clear tenant context and return the client to the pool. If clearing fails the
 * connection is destroyed instead, so no later borrower inherits this tenant's GUCs.
 */
export async function releaseTenantClient(client: PoolClient): Promise<void> {
  try {
    await clearTenantContext(client);
    client.release();
  } catch (err) {
    logger.warn({ err }, 'Failed to clear tenant context; discarding connection');
    client.release(err instanceof Error ? err : new Error(String(err)));
  }
}

export type UserAccess = { is_active: boolean; roles: string[] };

/** Active flag plus direct and assignment-group roles, in one pooled statement. */
export async function resolveUserAccess(userId: string, tenantId: string): Promise<UserAccess | null> {
  const result = await pool.query<UserAccess>(
    'SELECT is_active, roles FROM resolve_user_access($1, $2)',
    [userId, tenantId],
  );
  return result.rows[0] ?? null;
}

export type SessionAccess = UserAccess & { session_valid: boolean };

/** {@link resolveUserAccess} plus whether the login session is live (not revoked, not expired). */
export async function resolveSessionAccess(
  sessionId: string,
  userId: string,
  tenantId: string,
): Promise<SessionAccess | null> {
  const result = await pool.query<SessionAccess>(
    'SELECT is_active, roles, session_valid FROM resolve_session_access($1, $2, $3)',
    [sessionId, userId, tenantId],
  );
  return result.rows[0] ?? null;
}

export type SessionUser = {
  id: string;
  tenant_id: string;
  email: string;
  display_name: string;
  time_format: '12h' | '24h';
  date_format: 'DD.MM.YYYY' | 'MM/DD/YYYY' | 'YYYY-MM-DD';
  is_active: boolean;
  roles: string[];
  session_valid: boolean;
};

/** User behind a browser session cookie. The cookie carries the session id only. */
export async function lookupSessionUser(sessionId: string): Promise<SessionUser | null> {
  const result = await pool.query<SessionUser>(
    `SELECT id, tenant_id, email, display_name, time_format, date_format,
            is_active, roles, session_valid
     FROM lookup_session_user($1)`,
    [sessionId],
  );
  return result.rows[0] ?? null;
}

/** Bind a checked-out client to async continuation (Express next()). */
export function bindRequestClient(client: PoolClient, next: () => void): void {
  tenantAls.run({ client }, next);
}

/** Run a callback inside an explicit transaction on an already-scoped client. */
export async function withTransaction<T>(
  client: PoolClient,
  fn: (client: PoolClient) => Promise<T>,
  options?: { readOnly?: boolean },
): Promise<T> {
  await client.query(options?.readOnly ? 'BEGIN READ ONLY' : 'BEGIN');
  try {
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // ignore rollback failures on a dead connection
    }
    throw err;
  }
}

async function withScopedClient<T>(
  tenantId: string,
  userId: string,
  userRoles: string,
  beginTransaction: boolean,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    if (beginTransaction) await client.query('BEGIN');
    await setTenantContext(client, tenantId, userId, userRoles, { local: beginTransaction });
    const result = await tenantAls.run({ client }, () => fn(client));
    if (beginTransaction) await client.query('COMMIT');
    return result;
  } catch (err) {
    if (beginTransaction) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // ignore rollback failures on a dead connection
      }
    }
    throw err;
  } finally {
    await releaseTenantClient(client);
  }
}

/** Run a callback on a dedicated client with tenant context (no transaction). */
export async function withTenantContext<T>(
  tenantId: string,
  userId: string,
  userRoles: string,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  return withScopedClient(tenantId, userId, userRoles, false, fn);
}

/** Run a callback inside a transaction with tenant context set. */
export async function withTenantTransaction<T>(
  tenantId: string,
  userId: string,
  userRole: string,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  return withScopedClient(tenantId, userId, userRole, true, fn);
}

/** Get a raw client from the pool (caller must release). */
export async function getClient(): Promise<PoolClient> {
  return pool.connect();
}

/** Health check – can we reach the database? */
export async function healthCheck(): Promise<boolean> {
  try {
    await pool.query('SELECT 1');
    return true;
  } catch {
    return false;
  }
}

export function assertRuntimeRoleCannotBypassRls(): Promise<void> {
  return assertRoleCannotBypassRls(pool, config.db.user);
}

export function checkSchemaCompatibility(expectedVersion: string): Promise<SchemaCompatibilityCheck> {
  return checkSchema(pool, expectedVersion, (err) => {
    logger.error({ err, expectedVersion }, 'Failed to check schema compatibility');
  }, config.db.minSchemaVersion);
}

/** Graceful shutdown. */
export async function shutdown(): Promise<void> {
  await pool.end();
  logger.info('Database pool closed');
}

export const db = {
  query,
  getOne,
  getMany,
  getClient,
  setTenantContext,
  clearTenantContext,
  releaseTenantClient,
  resolveUserAccess,
  resolveSessionAccess,
  lookupSessionUser,
  bindRequestClient,
  withTransaction,
  withTenantContext,
  withTenantTransaction,
  healthCheck,
  assertRuntimeRoleCannotBypassRls,
  checkSchemaCompatibility,
  shutdown,
};
