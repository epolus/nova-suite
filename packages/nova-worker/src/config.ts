/* SPDX-License-Identifier: AGPL-3.0-only */
import { envSecret } from '@nova-suite/shared/node';

function env(name: string, fallback: string): string {
  const value = process.env[name];
  return value !== undefined && value !== '' ? value : fallback;
}

function secret(name: string, fallback: string): string {
  return envSecret(name, fallback);
}

function envInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export const config = {
  db: {
    host: env('POSTGRES_HOST', 'localhost'),
    port: envInt('POSTGRES_PORT', 5432),
    database: env('POSTGRES_DB', 'nova'),
    user: env('POSTGRES_APP_USER', 'nova_runtime'),
    password: secret('POSTGRES_APP_PASSWORD', secret('POSTGRES_PASSWORD', 'changeme')),
    expectedSchemaVersion: env('DB_SCHEMA_VERSION', 'v00.01.73'),
    sslCaPath: env('POSTGRES_SSL_CA_PATH', ''),
    minSchemaVersion: env('DB_MIN_SCHEMA_VERSION', 'v00.01.53'),
    sslMode: env('POSTGRES_SSLMODE', 'disable'),
    poolMax: envInt('DB_POOL_MAX', 15),
    statementTimeoutMs: envInt('DB_STATEMENT_TIMEOUT_MS', 120_000),
  },
  temporal: {
    address: env('TEMPORAL_ADDRESS', 'localhost:7233'),
    namespace: env('TEMPORAL_NAMESPACE', 'default'),
    taskQueue: env('TEMPORAL_TASK_QUEUE', 'nova-itsm'),
    retentionDays: envInt('TEMPORAL_RETENTION_DAYS', 30),
    /** In-flight activities get this long to finish after SIGTERM before they are cancelled. */
    shutdownGraceMs: envInt('WORKER_SHUTDOWN_GRACE_MS', 20_000),
  },
  /** Days to keep `audit_events` rows. 0 disables the daily purge. */
  audit: {
    retentionDays: envInt('AUDIT_RETENTION_DAYS', 365),
  },
  /** Must match nova-engine CREDENTIALS_MASTER_KEY for pgp_sym_decrypt. */
  credentials: {
    masterKey: secret('CREDENTIALS_MASTER_KEY', ''),
  },
  uploads: {
    dir: env('UPLOAD_DIR', '/data/uploads'),
  },
  engine: {
    baseUrl: env('NOVA_ENGINE_URL', 'http://nova-engine:4000'),
    automationKey: secret('CATALOG_AUTOMATION_SHARED_KEY', ''),
  },
  notifications: {
    emailEnabled: env('MAIL_NOTIFICATIONS_ENABLED', 'false') === 'true',
    sender: env('MAIL_FROM', 'no-reply@nova.local'),
    smtp: {
      host: env('SMTP_HOST', ''),
      port: envInt('SMTP_PORT', 587),
      user: env('SMTP_USER', ''),
      pass: secret('SMTP_PASS', ''),
      secure: env('SMTP_SECURE', 'false') === 'true',
    },
  },
} as const;
