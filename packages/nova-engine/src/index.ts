/* SPDX-License-Identifier: AGPL-3.0-only */
// ─── Nova Suite – Main Entry Point ───

import crypto from 'node:crypto';
import express from 'express';
import cors from 'cors';
import { authenticate, requireRole } from './middleware/auth';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import rateLimit from 'express-rate-limit';

import { config } from './config';
import { logger } from './logger';
import { db } from './data/db';
import { errorHandler } from './middleware/errorHandler';
import apiRouter from './api/routes';
import { openApiSpec } from './openapi';
import { cacheMetrics, cacheShutdown } from './cache/redis';
import {
  getWorkflowStartQueueStats,
  reconcileDataSourceSchedules,
  reconcileReportSchedules,
  reconcileInboundEmailPollSchedule,
  startWorkflowStartQueueDispatcher,
  stopWorkflowStartQueueDispatcher,
} from './temporal/workflow-start-queue';
import {
  checkTemporalHealth,
  closeTemporalClient,
  startAuditEventsRetentionSchedule,
  startDbSizeSnapshotSchedule,
  startMetricSnapshotSchedule,
  startProblemRecurrenceScanSchedule,
  startIncidentOpsScanSchedule,
  startRequestSlaScanSchedule,
} from './temporal/workflows';
import { metricsHandler, metricsMiddleware } from './observability/metrics';
import { requireSameOrigin } from './middleware/csrf';
import { TenantRateLimitStore } from './middleware/rate-limit-store';
import { rateLimitTenantKey } from './tenancy/resolve';
import { ipKeyGenerator } from 'express-rate-limit';

type SchemaRuntimeStatus = {
  compatible: boolean;
  expectedVersion: string;
  actualVersion: string | null;
  reason: string;
};

const schemaRuntimeStatus: SchemaRuntimeStatus = {
  compatible: false,
  expectedVersion: config.db.expectedSchemaVersion,
  actualVersion: null,
  reason: 'not_checked',
};
let dbSizeSnapshotScheduleStatus: 'not_started' | 'running' | 'failed' = 'not_started';
let metricSnapshotScheduleStatus: 'not_started' | 'running' | 'failed' = 'not_started';
let recurrenceScanScheduleStatus: 'not_started' | 'running' | 'failed' = 'not_started';
let inboundEmailPollScheduleStatus: 'not_started' | 'running' | 'failed' = 'not_started';
let auditEventsRetentionScheduleStatus: 'not_started' | 'running' | 'failed' = 'not_started';
let snapshotScheduleRetryTimer: NodeJS.Timeout | null = null;
let workflowDispatcherStarted = false;
let server: ReturnType<typeof app.listen> | null = null;

const app = express();
app.set('trust proxy', config.trustProxy);

// ─── Global Middleware ───
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      // Keep /docs usable on plain-http LAN/dev setups (no forced https asset upgrade).
      upgradeInsecureRequests: null,
    },
  },
}));
app.use(cors({ origin: config.cors.origin }));
app.use(express.json({
  limit: '1mb',
  verify: (req, _res, buf) => {
    (req as express.Request & { rawBody?: Buffer }).rawBody = Buffer.from(buf);
  },
}));
app.use(metricsMiddleware);

const tenantScopedKey = (req: express.Request): string =>
  `${rateLimitTenantKey(req)}:${ipKeyGenerator(req.ip ?? 'anonymous')}`;

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  store: new TenantRateLimitStore('auth'),
  passOnStoreError: true,
  keyGenerator: tenantScopedKey,
  message: { error: 'Too many authentication attempts. Please retry later.' },
});
const mutatingLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 240,
  standardHeaders: true,
  legacyHeaders: false,
  store: new TenantRateLimitStore('mutate'),
  passOnStoreError: true,
  keyGenerator: tenantScopedKey,
  message: { error: 'Rate limit exceeded. Please slow down and retry.' },
});
const metricsLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  store: new TenantRateLimitStore('metrics'),
  passOnStoreError: true,
  keyGenerator: tenantScopedKey,
  message: { error: 'Too many metrics requests. Please retry later.' },
});
app.use('/api', requireSameOrigin);
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/sso', authLimiter);
app.use('/api/auth/mfa', authLimiter);
app.use('/api', (req, res, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase())) {
    mutatingLimiter(req, res, next);
    return;
  }
  next();
});

// ─── Request Logging ───
app.use((req, _res, next) => {
  logger.info({ method: req.method, url: req.url }, 'request');
  next();
});

// ─── Liveness & Readiness Probes ───
// /livez: fast process liveness (zero external dependency checks; safe for k8s livenessProbe).
app.get('/livez', (_req, res) => {
  res.status(200).json({ status: 'alive', version: '0.1.9', timestamp: new Date().toISOString() });
});

// /readyz: traffic readiness (DB reachable and schema version compatible).
app.get('/readyz', async (_req, res) => {
  const dbOk = await db.healthCheck();
  const schemaCompatible = schemaRuntimeStatus.compatible;
  const ready = dbOk && schemaCompatible;
  res.status(ready ? 200 : 503).json({
    status: ready ? 'ready' : 'not_ready',
    checks: {
      database: dbOk ? 'connected' : 'disconnected',
      schema: schemaCompatible ? 'compatible' : 'mismatch',
    },
  });
});

// ─── Health Check (Detailed Diagnostics) ───
app.get('/health', async (_req, res) => {
  const dbOk = await db.healthCheck();
  const redis = cacheMetrics() as { connected?: boolean; enabled?: boolean };
  const temporalOk = await checkTemporalHealth();
  const queueStats = await getWorkflowStartQueueStats().catch(() => ({ pending: 0, failed: 0 }));
  const workerHeartbeat = await db.getOne<{ last_seen_at: string | null }>(
    'SELECT max(last_seen_at) AS last_seen_at FROM worker_heartbeats',
  ).catch(() => ({ last_seen_at: null }));
  const lastSeenAt = workerHeartbeat?.last_seen_at ? new Date(workerHeartbeat.last_seen_at).getTime() : null;
  const workerRecent = lastSeenAt !== null && Date.now() - lastSeenAt < 120_000;
  const schemaCompatible = schemaRuntimeStatus.compatible;

  const status = dbOk && temporalOk && workerRecent && schemaCompatible ? 'healthy' : 'degraded';
  res.status(status === 'healthy' ? 200 : 503).json({
    status,
    version: '0.1.9',
    timestamp: new Date().toISOString(),
    checks: {
      database: dbOk ? 'connected' : 'disconnected',
      redis: redis.enabled ? (redis.connected ? 'connected' : 'disconnected') : 'disabled',
      temporal: temporalOk ? 'connected' : 'disconnected',
      worker: workerRecent ? 'alive' : 'stale',
      schema: schemaCompatible ? 'compatible' : 'mismatch',
      schema_expected_version: schemaRuntimeStatus.expectedVersion,
      schema_actual_version: schemaRuntimeStatus.actualVersion,
      schema_reason: schemaRuntimeStatus.reason,
      workflow_start_queue_pending: queueStats.pending,
      workflow_start_queue_failed: queueStats.failed,
      db_size_snapshot_schedule: dbSizeSnapshotScheduleStatus,
      metric_snapshot_schedule: metricSnapshotScheduleStatus,
      recurrence_scan_schedule: recurrenceScanScheduleStatus,
    },
  });
});

function isLoopbackIp(ip: string | undefined): boolean {
  if (!ip) return false;
  const normalized = ip.startsWith('::ffff:') ? ip.slice(7) : ip;
  return normalized === '127.0.0.1' || normalized === '::1';
}

function hasValidMetricsToken(req: express.Request): boolean {
  const expected = config.metrics.token;
  if (!expected) return false;
  const auth = req.headers.authorization;
  if (!auth?.startsWith('Bearer ')) return false;
  const provided = auth.slice(7).trim();
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

app.get('/metrics', metricsLimiter, (req, res, next) => {
  if (config.metrics.token) {
    if (hasValidMetricsToken(req)) {
      void metricsHandler(req, res);
      return;
    }
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  if (isLoopbackIp(req.socket.remoteAddress)) {
    void metricsHandler(req, res);
    return;
  }
  // Non-loopback scrapes without METRICS_TOKEN require an authenticated admin session.
  void authenticate(req, res, (authErr?: unknown) => {
    if (authErr) { next(authErr); return; }
    requireRole('admin')(req, res, (roleErr?: unknown) => {
      if (roleErr) { next(roleErr); return; }
      void metricsHandler(req, res);
    });
  });
});

// ─── OpenAPI / Swagger UI ───
app.use('/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec, {
  customSiteTitle: 'Nova Suite API Docs',
  customCss: '.swagger-ui .topbar { display: none }',
}));
app.get('/docs.json', (_req, res) => res.json(openApiSpec));

// ─── API Routes ───
app.use('/api', apiRouter);

// ─── 404 Handler ───
app.use((_req, res) => {
  res.status(404).json({ error: 'Not found', code: 'NOT_FOUND' });
});

// ─── Global Error Handler ───
app.use(errorHandler);

async function ensureDbSizeSnapshotScheduleStarted(): Promise<void> {
  try {
    await startDbSizeSnapshotSchedule();
    dbSizeSnapshotScheduleStatus = 'running';
  } catch (err) {
    dbSizeSnapshotScheduleStatus = 'failed';
    logger.warn({ err }, 'DB size snapshot schedule startup failed; will retry in background');
  }
}

async function ensureMetricSnapshotScheduleStarted(): Promise<void> {
  try {
    await startMetricSnapshotSchedule();
    metricSnapshotScheduleStatus = 'running';
  } catch (err) {
    metricSnapshotScheduleStatus = 'failed';
    logger.warn({ err }, 'Metric snapshot schedule startup failed; will retry in background');
  }
}

async function ensureRecurrenceScanScheduleStarted(): Promise<void> {
  try {
    await startProblemRecurrenceScanSchedule();
    await startIncidentOpsScanSchedule();
    await startRequestSlaScanSchedule();
    recurrenceScanScheduleStatus = 'running';
  } catch (err) {
    recurrenceScanScheduleStatus = 'failed';
    logger.warn({ err }, 'Problem recurrence scan schedule startup failed; will retry in background');
  }
}

async function ensureInboundEmailPollScheduleStarted(): Promise<void> {
  try {
    await reconcileInboundEmailPollSchedule();
    inboundEmailPollScheduleStatus = 'running';
  } catch (err) {
    inboundEmailPollScheduleStatus = 'failed';
    logger.warn({ err }, 'Inbound email poll schedule reconcile failed; will retry in background');
  }
}

async function ensureAuditEventsRetentionScheduleStarted(): Promise<void> {
  try {
    await startAuditEventsRetentionSchedule();
    auditEventsRetentionScheduleStatus = 'running';
  } catch (err) {
    auditEventsRetentionScheduleStatus = 'failed';
    logger.warn({ err }, 'Audit events retention schedule startup failed; will retry in background');
  }
}

async function ensureSnapshotSchedulesStarted(): Promise<void> {
  await Promise.all([
    ensureDbSizeSnapshotScheduleStarted(),
    ensureMetricSnapshotScheduleStarted(),
    ensureRecurrenceScanScheduleStarted(),
    ensureInboundEmailPollScheduleStarted(),
    ensureAuditEventsRetentionScheduleStarted(),
  ]);

  if (
    dbSizeSnapshotScheduleStatus === 'running'
    && metricSnapshotScheduleStatus === 'running'
    && recurrenceScanScheduleStatus === 'running'
    && inboundEmailPollScheduleStatus === 'running'
    && auditEventsRetentionScheduleStatus === 'running'
  ) {
    if (snapshotScheduleRetryTimer) {
      clearInterval(snapshotScheduleRetryTimer);
      snapshotScheduleRetryTimer = null;
    }
  }
}

async function bootstrap(): Promise<void> {
  await db.assertRuntimeRoleCannotBypassRls();

  const schemaCheck = await db.checkSchemaCompatibility(config.db.expectedSchemaVersion);
  schemaRuntimeStatus.compatible = schemaCheck.ok;
  schemaRuntimeStatus.expectedVersion = schemaCheck.expectedVersion;
  schemaRuntimeStatus.actualVersion = schemaCheck.actualVersion;
  schemaRuntimeStatus.reason = schemaCheck.reason;

  if (!schemaCheck.ok) {
    logger.warn(
      {
        expectedVersion: schemaCheck.expectedVersion,
        actualVersion: schemaCheck.actualVersion,
        reason: schemaCheck.reason,
        errorCode: schemaCheck.errorCode,
      },
      'Database schema version mismatch detected; API will run in degraded mode',
    );
  }

  server = app.listen(config.port, () => {
    logger.info(
      {
        port: config.port,
        env: config.nodeEnv,
        docs: `http://localhost:${config.port}/docs`,
      },
      'Nova Suite API started',
    );
  });

  if (schemaCheck.ok) {
    startWorkflowStartQueueDispatcher();
    workflowDispatcherStarted = true;
    void reconcileDataSourceSchedules().catch((err) => {
      logger.warn({ err }, 'Data source schedule reconcile failed; enabled schedules will retry on the next engine start');
    });
    void reconcileReportSchedules().catch((err) => {
      logger.warn({ err }, 'Report schedule reconcile failed; enabled schedules will retry on the next engine start');
    });
    await ensureSnapshotSchedulesStarted();
    if (
      dbSizeSnapshotScheduleStatus !== 'running'
      || metricSnapshotScheduleStatus !== 'running'
      || recurrenceScanScheduleStatus !== 'running'
      || inboundEmailPollScheduleStatus !== 'running'
      || auditEventsRetentionScheduleStatus !== 'running'
    ) {
      snapshotScheduleRetryTimer = setInterval(() => {
        void ensureSnapshotSchedulesStarted();
      }, 30_000);
    }
  } else {
    dbSizeSnapshotScheduleStatus = 'not_started';
    metricSnapshotScheduleStatus = 'not_started';
    recurrenceScanScheduleStatus = 'not_started';
    inboundEmailPollScheduleStatus = 'not_started';
    auditEventsRetentionScheduleStatus = 'not_started';
    logger.warn('Workflow start queue dispatcher disabled due to schema incompatibility');
  }
}

// ─── Graceful Shutdown ───
const SHUTDOWN_TIMEOUT_MS = 10_000;
let shuttingDown = false;

async function shutdown(reason: string, exitCode = 0): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ reason }, 'Shutting down...');
  setTimeout(() => {
    logger.error({ timeoutMs: SHUTDOWN_TIMEOUT_MS }, 'Graceful shutdown timed out; forcing exit');
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS).unref();

  if (snapshotScheduleRetryTimer) {
    clearInterval(snapshotScheduleRetryTimer);
    snapshotScheduleRetryTimer = null;
  }
  if (workflowDispatcherStarted) await stopWorkflowStartQueueDispatcher();
  if (server) {
    const closing = server;
    // Stop accepting connections and finish in-flight requests; idle keep-alive sockets would block close().
    await new Promise<void>((resolve) => {
      closing.close(() => resolve());
      closing.closeIdleConnections();
    });
  }
  const steps: Array<[string, () => Promise<void>]> = [
    ['temporal', closeTemporalClient],
    ['cache', cacheShutdown],
    ['database', () => db.shutdown()],
  ];
  for (const [name, close] of steps) {
    try {
      await close();
    } catch (err) {
      logger.warn({ err, resource: name }, 'Error while closing resource during shutdown');
    }
  }
  process.exit(exitCode);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('unhandledRejection', (reason) => {
  logger.error({ err: reason }, 'Unhandled promise rejection');
});
process.on('uncaughtException', (err) => {
  logger.fatal({ err }, 'Uncaught exception; shutting down');
  void shutdown('uncaughtException', 1);
});

void bootstrap().catch((err) => {
  logger.error({ err }, 'Fatal startup error');
  process.exit(1);
});

export default app;
