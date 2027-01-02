/* SPDX-License-Identifier: AGPL-3.0-only */
import {
  Connection,
  Client,
  ScheduleAlreadyRunning,
  ScheduleNotFoundError,
  ScheduleOverlapPolicy,
  WorkflowExecutionAlreadyStartedError,
} from '@temporalio/client';
import { temporalConnectConfig } from '@nova-suite/shared/node';
import { config } from '../config';
import { logger } from '../logger';

const TASK_QUEUE = config.temporal.taskQueue;

let connection: Connection | null = null;
let clientPromise: Promise<Client> | null = null;

function resetTemporalClientCache(): void {
  const stale = connection;
  connection = null;
  clientPromise = null;
  if (stale) {
    void stale.close().catch((err) => logger.debug({ err }, 'Closing stale Temporal connection failed'));
  }
}

export async function closeTemporalClient(): Promise<void> {
  const current = connection;
  connection = null;
  clientPromise = null;
  if (current) await current.close();
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: NodeJS.Timeout | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Temporal health check timed out')), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Shared lazily-connected client; concurrent callers reuse one connection attempt. */
export function getTemporalClient(): Promise<Client> {
  if (!clientPromise) {
    const pending = Connection.connect(temporalConnectConfig(config.temporal.address)).then((conn) => {
      connection = conn;
      return new Client({ connection: conn, namespace: config.temporal.namespace });
    });
    clientPromise = pending;
    pending.catch(() => {
      if (clientPromise === pending) clientPromise = null;
    });
  }
  return clientPromise;
}

export async function checkTemporalHealth(timeoutMs = 2000): Promise<boolean> {
  try {
    const cl = await getTemporalClient();
    await withTimeout(
      cl.connection.workflowService.describeNamespace({ namespace: config.temporal.namespace }),
      timeoutMs,
    );
    return true;
  } catch {
    resetTemporalClientCache();
    return false;
  }
}

export async function startIncidentEscalation(params: {
  incidentId: string;
  tenantId: string;
  priority: number;
  slaDueAt: string;
  responseDueAt?: string | null;
}): Promise<string> {
  const workflowId = `incident-escalation-${params.incidentId}`;
  try {
    const cl = await getTemporalClient();
    const handle = await cl.workflow.start('incidentEscalation', {
      taskQueue: TASK_QUEUE,
      workflowId,
      args: [params],
      workflowExecutionTimeout: '7 days',
    });
    logger.info({ workflowId: handle.workflowId, incidentId: params.incidentId }, 'Started escalation workflow');
    return handle.workflowId;
  } catch (err) {
    if (err instanceof WorkflowExecutionAlreadyStartedError) {
      logger.info({ workflowId, incidentId: params.incidentId }, 'Incident escalation workflow already running');
      return workflowId;
    }
    logger.error({ err, incidentId: params.incidentId }, 'Failed to start escalation workflow');
    throw err;
  }
}

export async function startCatalogFulfillment(params: {
  requestId: string;
  tenantId: string;
  serviceItemId: string;
}): Promise<string> {
  const workflowId = `catalog-fulfillment-${params.requestId}`;
  try {
    const cl = await getTemporalClient();
    const handle = await cl.workflow.start('catalogFulfillment', {
      taskQueue: TASK_QUEUE,
      workflowId,
      args: [params],
      workflowExecutionTimeout: '30 days',
    });
    logger.info({ workflowId: handle.workflowId, requestId: params.requestId }, 'Started catalog fulfillment workflow');
    return handle.workflowId;
  } catch (err) {
    if (err instanceof WorkflowExecutionAlreadyStartedError) {
      logger.info({ workflowId, requestId: params.requestId }, 'Catalog fulfillment workflow already running');
      return workflowId;
    }
    logger.error({ err, requestId: params.requestId }, 'Failed to start catalog fulfillment workflow');
    throw err;
  }
}

export async function startServiceNowMigration(params: {
  runId: string;
  tenantId: string;
}): Promise<string> {
  const workflowId = `servicenow-migration-${params.runId}`;
  try {
    const cl = await getTemporalClient();
    const handle = await cl.workflow.start('serviceNowCatalogMigration', {
      taskQueue: TASK_QUEUE,
      workflowId,
      args: [params],
      workflowExecutionTimeout: '6 hours',
    });
    logger.info({ workflowId: handle.workflowId, runId: params.runId }, 'Started ServiceNow migration workflow');
    return handle.workflowId;
  } catch (err) {
    if (err instanceof WorkflowExecutionAlreadyStartedError) return workflowId;
    logger.error({ err, runId: params.runId }, 'Failed to start ServiceNow migration workflow');
    throw err;
  }
}

export async function signalTaskCompleted(
  requestId: string,
  taskId: string,
  outcome: string,
  notes: string | null,
  userId: string,
): Promise<void> {
  try {
    const cl = await getTemporalClient();
    const handle = cl.workflow.getHandle(`catalog-fulfillment-${requestId}`);
    await handle.signal('taskCompleted', { taskId, outcome, notes, userId });
    logger.info({ requestId, taskId, outcome }, 'Sent taskCompleted signal');
  } catch (err) {
    logger.warn({ err, requestId, taskId }, 'Could not signal catalog fulfillment workflow');
    throw err;
  }
}

const DATA_SOURCE_RUN_TIMEOUT = '2 hours' as const;

export function dataSourceScheduleId(dataSourceId: string): string {
  return `datasource-schedule-${dataSourceId}`;
}

function dataSourceScheduleAction(params: { dataSourceId: string; tenantId: string }) {
  return {
    type: 'startWorkflow' as const,
    workflowType: 'dataSourceSync',
    taskQueue: TASK_QUEUE,
    workflowId: `datasource-scheduled-${params.dataSourceId}`,
    args: [{
      dataSourceId: params.dataSourceId,
      tenantId: params.tenantId,
      triggerType: 'scheduled' as const,
    }],
    // Each scheduled run is its own workflow. This timeout bounds that run,
    // not the lifetime of the schedule.
    workflowExecutionTimeout: DATA_SOURCE_RUN_TIMEOUT,
    workflowRunTimeout: DATA_SOURCE_RUN_TIMEOUT,
  };
}

async function terminateLegacyDataSourceCron(cl: Client, dataSourceId: string): Promise<void> {
  // Older builds registered a cron workflow under this id. Cron cancel only
  // stops the current run, and a short execution timeout closed the chain
  // before the next tick. Terminate so a Schedule is the only timer left.
  try {
    const handle = cl.workflow.getHandle(dataSourceScheduleId(dataSourceId));
    await handle.terminate('Replaced by data source Schedule');
  } catch {
    // No legacy cron workflow is open.
  }
}

async function ensureDataSourceSchedule(params: {
  dataSourceId: string;
  tenantId: string;
  cronSchedule?: string;
}): Promise<string> {
  const cronSchedule = params.cronSchedule?.trim() || '0 2 * * *';
  const scheduleId = dataSourceScheduleId(params.dataSourceId);
  const cl = await getTemporalClient();
  await terminateLegacyDataSourceCron(cl, params.dataSourceId);

  const action = dataSourceScheduleAction(params);
  const policies = {
    overlap: ScheduleOverlapPolicy.SKIP,
    catchupWindow: '1 day' as const,
    pauseOnFailure: false,
  };

  try {
    await cl.schedule.create({
      scheduleId,
      spec: { cronExpressions: [cronSchedule] },
      action,
      policies,
    });
    logger.info({ scheduleId, dataSourceId: params.dataSourceId, cronSchedule }, 'Created data source schedule');
  } catch (err) {
    if (!(err instanceof ScheduleAlreadyRunning)) throw err;
    const handle = cl.schedule.getHandle(scheduleId);
    await handle.update((previous) => ({
      spec: { cronExpressions: [cronSchedule] },
      action,
      policies: {
        ...previous.policies,
        ...policies,
      },
      state: {
        paused: false,
        note: 'Data source sync schedule',
      },
    }));
    logger.info({ scheduleId, dataSourceId: params.dataSourceId, cronSchedule }, 'Updated data source schedule');
  }

  return scheduleId;
}

export async function startDataSourceSync(params: {
  dataSourceId: string;
  tenantId: string;
  cronSchedule?: string;
  immediate?: boolean;
}): Promise<string> {
  if (!params.immediate) {
    try {
      return await ensureDataSourceSchedule(params);
    } catch (err) {
      logger.error({ err, dataSourceId: params.dataSourceId }, 'Failed to start data source schedule');
      throw err;
    }
  }

  const workflowId = `datasource-run-${params.dataSourceId}-${Date.now()}`;
  try {
    const cl = await getTemporalClient();
    const handle = await cl.workflow.start('dataSourceSync', {
      taskQueue: TASK_QUEUE,
      workflowId,
      args: [{
        dataSourceId: params.dataSourceId,
        tenantId: params.tenantId,
        triggerType: 'manual',
      }],
      workflowExecutionTimeout: DATA_SOURCE_RUN_TIMEOUT,
    });
    logger.info({ workflowId: handle.workflowId, dataSourceId: params.dataSourceId }, 'Started data source sync workflow');
    return handle.workflowId;
  } catch (err) {
    if (err instanceof WorkflowExecutionAlreadyStartedError) {
      logger.info({ workflowId, dataSourceId: params.dataSourceId }, 'Data source sync workflow already running');
      return workflowId;
    }
    logger.error({ err, dataSourceId: params.dataSourceId }, 'Failed to start data source sync workflow');
    throw err;
  }
}

const REPORT_SCHEDULE_RUN_TIMEOUT = '10 minutes' as const;

export function reportScheduleId(reportDefinitionId: string): string {
  return `report-schedule-${reportDefinitionId}`;
}

function reportScheduleAction(params: { reportDefinitionId: string; tenantId: string }) {
  return {
    type: 'startWorkflow' as const,
    workflowType: 'reportSchedule',
    taskQueue: TASK_QUEUE,
    workflowId: `report-scheduled-${params.reportDefinitionId}`,
    args: [{
      reportDefinitionId: params.reportDefinitionId,
      tenantId: params.tenantId,
    }],
    workflowExecutionTimeout: REPORT_SCHEDULE_RUN_TIMEOUT,
    workflowRunTimeout: REPORT_SCHEDULE_RUN_TIMEOUT,
  };
}

export async function startReportSchedule(params: {
  reportDefinitionId: string;
  tenantId: string;
  cronSchedule?: string;
}): Promise<string> {
  const cronSchedule = params.cronSchedule?.trim() || '0 6 * * *';
  const scheduleId = reportScheduleId(params.reportDefinitionId);
  const cl = await getTemporalClient();
  const action = reportScheduleAction(params);
  const policies = {
    overlap: ScheduleOverlapPolicy.SKIP,
    catchupWindow: '1 day' as const,
    pauseOnFailure: false,
  };

  try {
    await cl.schedule.create({
      scheduleId,
      spec: { cronExpressions: [cronSchedule] },
      action,
      policies,
    });
    logger.info({ scheduleId, reportDefinitionId: params.reportDefinitionId, cronSchedule }, 'Created report schedule');
  } catch (err) {
    if (!(err instanceof ScheduleAlreadyRunning)) throw err;
    const handle = cl.schedule.getHandle(scheduleId);
    await handle.update((previous) => ({
      spec: { cronExpressions: [cronSchedule] },
      action,
      policies: {
        ...previous.policies,
        ...policies,
      },
      state: {
        paused: false,
        note: 'Scheduled report',
      },
    }));
    logger.info({ scheduleId, reportDefinitionId: params.reportDefinitionId, cronSchedule }, 'Updated report schedule');
  }

  return scheduleId;
}

export async function cancelReportSchedule(reportDefinitionId: string): Promise<void> {
  const scheduleId = reportScheduleId(reportDefinitionId);
  try {
    const cl = await getTemporalClient();
    try {
      await cl.schedule.getHandle(scheduleId).delete();
      logger.info({ reportDefinitionId, scheduleId }, 'Deleted report schedule');
    } catch (err) {
      if (!(err instanceof ScheduleNotFoundError)) {
        logger.warn({ err, reportDefinitionId, scheduleId }, 'Could not delete report schedule');
      }
    }
  } catch (err) {
    logger.warn({ err, reportDefinitionId }, 'Could not cancel report schedule (may not exist)');
  }
}

export async function cancelDataSourceSchedule(dataSourceId: string): Promise<void> {
  const scheduleId = dataSourceScheduleId(dataSourceId);
  try {
    const cl = await getTemporalClient();
    try {
      await cl.schedule.getHandle(scheduleId).delete();
      logger.info({ dataSourceId, scheduleId }, 'Deleted data source schedule');
    } catch (err) {
      if (!(err instanceof ScheduleNotFoundError)) {
        logger.warn({ err, dataSourceId, scheduleId }, 'Could not delete data source schedule');
      }
    }
    await terminateLegacyDataSourceCron(cl, dataSourceId);
  } catch (err) {
    logger.warn({ err, dataSourceId }, 'Could not cancel data source schedule (may not exist)');
  }
}

/** Restart SLA clocks after reclassification by replacing the running escalation workflow. */
export async function restartIncidentEscalation(params: {
  incidentId: string;
  tenantId: string;
  priority: number;
  slaDueAt: string;
  responseDueAt?: string | null;
}): Promise<string> {
  const workflowId = `incident-escalation-${params.incidentId}`;
  try {
    const cl = await getTemporalClient();
    const handle = cl.workflow.getHandle(workflowId);
    await handle.terminate('SLA reclassified');
  } catch (err) {
    logger.warn({ err, incidentId: params.incidentId }, 'Could not terminate escalation workflow before restart');
  }
  return startIncidentEscalation(params);
}

export async function signalIncidentResolved(incidentId: string): Promise<void> {
  try {
    const cl = await getTemporalClient();
    const handle = cl.workflow.getHandle(`incident-escalation-${incidentId}`);
    await handle.signal('incidentResolved');
    logger.info({ incidentId }, 'Sent resolved signal to escalation workflow');
  } catch (err) {
    // Workflow may have already completed — don't fail the HTTP request
    logger.warn({ err, incidentId }, 'Could not signal escalation workflow (may have already completed)');
  }
}

export async function startIncidentAutoClose(params: {
  incidentId: string;
  tenantId: string;
  autoCloseAfterDays?: number;
}): Promise<string> {
  const workflowId = `incident-autoclose-${params.incidentId}`;
  const autoCloseAfterDays = params.autoCloseAfterDays ?? 7;
  try {
    const cl = await getTemporalClient();
    const handle = await cl.workflow.start('incidentAutoClose', {
      taskQueue: TASK_QUEUE,
      workflowId,
      args: [{
        incidentId: params.incidentId,
        tenantId: params.tenantId,
        autoCloseAfterDays,
      }],
      workflowExecutionTimeout: `${autoCloseAfterDays + 1} days`,
    });
    logger.info({ workflowId: handle.workflowId, incidentId: params.incidentId }, 'Started incident auto-close workflow');
    return handle.workflowId;
  } catch (err) {
    if (err instanceof WorkflowExecutionAlreadyStartedError) {
      logger.info({ workflowId, incidentId: params.incidentId }, 'Incident auto-close workflow already running');
      return workflowId;
    }
    logger.error({ err, incidentId: params.incidentId }, 'Failed to start incident auto-close workflow');
    throw err;
  }
}

export async function cancelIncidentAutoClose(incidentId: string): Promise<void> {
  try {
    const cl = await getTemporalClient();
    const handle = cl.workflow.getHandle(`incident-autoclose-${incidentId}`);
    await handle.cancel();
    logger.info({ incidentId }, 'Cancelled incident auto-close workflow');
  } catch (err) {
    // Workflow may not exist/already completed — ignore to keep API path resilient
    logger.warn({ err, incidentId }, 'Could not cancel incident auto-close workflow');
  }
}

export async function startKnowledgeApproval(params: {
  articleId: string;
  tenantId: string;
  steps: { step_order: number; assignment_group_id: string }[];
}): Promise<string> {
  const workflowId = `kb-approval-${params.articleId}`;
  try {
    const cl = await getTemporalClient();
    const handle = await cl.workflow.start('knowledgeApproval', {
      taskQueue: TASK_QUEUE,
      workflowId,
      args: [params],
      workflowExecutionTimeout: '30 days',
    });
    logger.info({ workflowId: handle.workflowId, articleId: params.articleId }, 'Started knowledge approval workflow');
    return handle.workflowId;
  } catch (err) {
    if (err instanceof WorkflowExecutionAlreadyStartedError) {
      logger.info({ workflowId, articleId: params.articleId }, 'Knowledge approval workflow already running');
      return workflowId;
    }
    logger.error({ err, articleId: params.articleId }, 'Failed to start knowledge approval workflow');
    throw err;
  }
}

export async function signalKnowledgeApprovalDecision(
  articleId: string,
  stepOrder: number,
  decision: 'approved' | 'rejected',
): Promise<void> {
  const workflowId = `kb-approval-${articleId}`;
  let lastError: unknown;
  for (let attempt = 0; attempt < 8; attempt++) {
    try {
      const cl = await getTemporalClient();
      const handle = cl.workflow.getHandle(workflowId);
      await handle.signal('kbApprovalDecision', { stepOrder, decision });
      logger.info({ articleId, stepOrder, decision }, 'Sent KB approval decision signal');
      return;
    } catch (err) {
      lastError = err;
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
  }
  logger.warn({ err: lastError, articleId, stepOrder }, 'Could not signal KB approval workflow');
}

export async function startNotificationDispatch(params: {
  tenantId: string;
  entityType: 'incident' | 'request' | 'change' | 'problem' | 'knowledge' | 'major_incident' | 'alert';
  triggerKey: string;
  entityId: string;
  actorUserId?: string | null;
  workflowId?: string;
}): Promise<string> {
  const workflowId = params.workflowId
    || `notification-dispatch-${params.entityType}-${params.entityId}-${params.triggerKey}-${Date.now()}`;
  try {
    const cl = await getTemporalClient();
    const handle = await cl.workflow.start('notificationDispatch', {
      taskQueue: TASK_QUEUE,
      workflowId,
      args: [params],
      workflowExecutionTimeout: '5 minutes',
    });
    logger.info(
      { workflowId: handle.workflowId, entityType: params.entityType, entityId: params.entityId, triggerKey: params.triggerKey },
      'Started notification dispatch workflow',
    );
    return handle.workflowId;
  } catch (err) {
    if (err instanceof WorkflowExecutionAlreadyStartedError) {
      logger.info({ workflowId, triggerKey: params.triggerKey, entityId: params.entityId }, 'Notification dispatch workflow already running');
      return workflowId;
    }
    logger.warn({ err, triggerKey: params.triggerKey, entityId: params.entityId }, 'Failed to start notification dispatch workflow');
    throw err;
  }
}

async function upsertSystemSchedule(params: {
  scheduleId: string;
  workflowType: string;
  cronSchedule: string;
  label: string;
}): Promise<string> {
  const { scheduleId, workflowType, cronSchedule, label } = params;
  try {
    const cl = await getTemporalClient();
    try {
      await cl.schedule.create({
        scheduleId,
        spec: { cronExpressions: [cronSchedule] },
        action: {
          type: 'startWorkflow',
          workflowType,
          args: [],
          taskQueue: TASK_QUEUE,
        },
        policies: { overlap: ScheduleOverlapPolicy.SKIP },
      });
      logger.info({ scheduleId, cronSchedule }, `Created ${label}`);
      return scheduleId;
    } catch (err) {
      if (err instanceof ScheduleAlreadyRunning) {
        await cl.schedule.getHandle(scheduleId).update((prev) => ({
          ...prev,
          spec: { cronExpressions: [cronSchedule] },
          action: {
            type: 'startWorkflow',
            workflowType,
            args: [],
            taskQueue: TASK_QUEUE,
          },
          policies: { overlap: ScheduleOverlapPolicy.SKIP },
        }));
        logger.info({ scheduleId, cronSchedule }, `Updated ${label}`);
        return scheduleId;
      }
      throw err;
    }
  } catch (err) {
    logger.warn({ err, scheduleId }, `Failed to ensure ${label}`);
    throw err;
  }
}

/** Default: once daily at 02:00 UTC (same convention as data source sync default). */
export async function startMetricSnapshotSchedule(cronSchedule = '0 2 * * *'): Promise<string> {
  return upsertSystemSchedule({
    scheduleId: 'metric-snapshots-daily-schedule',
    workflowType: 'metricSnapshotsDaily',
    cronSchedule,
    label: 'metric snapshot schedule',
  });
}

/** Default: once daily at 02:00 UTC (same convention as data source sync default). */
export async function startDbSizeSnapshotSchedule(cronSchedule = '0 2 * * *'): Promise<string> {
  return upsertSystemSchedule({
    scheduleId: 'system-metrics-db-size-snapshot-schedule',
    workflowType: 'systemMetricsDbSizeSnapshot',
    cronSchedule,
    label: 'DB size snapshot schedule',
  });
}

/** Every 15 minutes: request and request-task SLA warning/breach scan. */
export async function startRequestSlaScanSchedule(cronSchedule = '*/15 * * * *'): Promise<string> {
  return upsertSystemSchedule({
    scheduleId: 'request-sla-scan-schedule',
    workflowType: 'requestSlaScan',
    cronSchedule,
    label: 'request SLA scan schedule',
  });
}

/** Hourly inactivity, caller-strike, and OLA breach scan. */
export async function startIncidentOpsScanSchedule(cronSchedule = '0 * * * *'): Promise<string> {
  return upsertSystemSchedule({
    scheduleId: 'incident-ops-scan-schedule',
    workflowType: 'incidentOpsScan',
    cronSchedule,
    label: 'incident ops scan schedule',
  });
}

/** Default: daily at 02:15 UTC, after the metric snapshot jobs. */
export async function startProblemRecurrenceScanSchedule(cronSchedule = '15 2 * * *'): Promise<string> {
  return upsertSystemSchedule({
    scheduleId: 'problem-recurrence-scan-schedule',
    workflowType: 'problemRecurrenceScan',
    cronSchedule,
    label: 'problem recurrence scan schedule',
  });
}

export const INBOUND_EMAIL_POLL_SCHEDULE_ID = 'inbound-email-poll-schedule';

/** Poll IMAP mailboxes; default every minute (each mailbox has its own poll_interval_seconds). */
export async function startInboundEmailPollSchedule(cronSchedule = '* * * * *'): Promise<string> {
  return upsertSystemSchedule({
    scheduleId: INBOUND_EMAIL_POLL_SCHEDULE_ID,
    workflowType: 'inboundEmailPoll',
    cronSchedule,
    label: 'inbound email poll schedule',
  });
}

/** Remove the poll schedule when no active mailboxes remain. */
export async function stopInboundEmailPollSchedule(): Promise<void> {
  const scheduleId = INBOUND_EMAIL_POLL_SCHEDULE_ID;
  try {
    const cl = await getTemporalClient();
    await cl.schedule.getHandle(scheduleId).delete();
    logger.info({ scheduleId }, 'Deleted inbound email poll schedule');
  } catch (err) {
    if (err instanceof ScheduleNotFoundError) return;
    logger.warn({ err, scheduleId }, 'Could not delete inbound email poll schedule');
    throw err;
  }
}

/** Default: daily at 03:00 UTC, after metric / DB-size / recurrence jobs. */
export async function startAuditEventsRetentionSchedule(cronSchedule = '0 3 * * *'): Promise<string> {
  return upsertSystemSchedule({
    scheduleId: 'audit-events-retention-schedule',
    workflowType: 'auditEventsRetention',
    cronSchedule,
    label: 'audit events retention schedule',
  });
}

export async function startMajorIncidentWorkflow(params: {
  majorIncidentId: string;
  tenantId: string;
  title: string;
}): Promise<string> {
  const workflowId = `major-incident-${params.majorIncidentId}`;
  try {
    const cl = await getTemporalClient();
    const handle = await cl.workflow.start('majorIncidentWorkflow', {
      taskQueue: TASK_QUEUE,
      workflowId,
      args: [params],
      workflowExecutionTimeout: '30 days',
    });
    logger.info({ workflowId: handle.workflowId, majorIncidentId: params.majorIncidentId }, 'Started major incident workflow');
    return handle.workflowId;
  } catch (err) {
    if (err instanceof WorkflowExecutionAlreadyStartedError) {
      logger.info({ workflowId, majorIncidentId: params.majorIncidentId }, 'Major incident workflow already running');
      return workflowId;
    }
    logger.error({ err, majorIncidentId: params.majorIncidentId }, 'Failed to start major incident workflow');
    throw err;
  }
}

export async function signalMajorIncidentDeclareResolved(majorIncidentId: string): Promise<void> {
  try {
    const cl = await getTemporalClient();
    const handle = cl.workflow.getHandle(`major-incident-${majorIncidentId}`);
    await handle.signal('declareResolved');
    logger.info({ majorIncidentId }, 'Sent declareResolved to major incident workflow');
  } catch (err) {
    logger.warn({ err, majorIncidentId }, 'Could not signal major incident workflow declareResolved');
  }
}

export async function signalMajorIncidentStakeholderUpdate(majorIncidentId: string): Promise<void> {
  try {
    const cl = await getTemporalClient();
    const handle = cl.workflow.getHandle(`major-incident-${majorIncidentId}`);
    await handle.signal('stakeholderUpdatePosted');
    logger.info({ majorIncidentId }, 'Sent stakeholderUpdatePosted to major incident workflow');
  } catch (err) {
    logger.warn({ err, majorIncidentId }, 'Could not signal major incident stakeholder update');
  }
}

export async function queryMajorIncidentWorkflowStatus(majorIncidentId: string): Promise<{
  phase: string;
  majorIncidentId: string;
} | null> {
  try {
    const cl = await getTemporalClient();
    const handle = cl.workflow.getHandle(`major-incident-${majorIncidentId}`);
    return await handle.query('getMajorIncidentStatus');
  } catch (err) {
    logger.warn({ err, majorIncidentId }, 'Could not query major incident workflow');
    return null;
  }
}

export async function startDataManagementJob(params: {
  jobId: string;
  tenantId: string;
}): Promise<string> {
  const workflowId = `data-management-${params.jobId}`;
  try {
    const cl = await getTemporalClient();
    const handle = await cl.workflow.start('dataManagementJob', {
      taskQueue: TASK_QUEUE,
      workflowId,
      args: [{ jobId: params.jobId, tenantId: params.tenantId }],
      workflowExecutionTimeout: '6 hours',
    });
    logger.info({ workflowId: handle.workflowId, jobId: params.jobId }, 'Started data management job');
    return handle.workflowId;
  } catch (err) {
    if (err instanceof WorkflowExecutionAlreadyStartedError) {
      logger.info({ workflowId, jobId: params.jobId }, 'Data management job already running');
      return workflowId;
    }
    logger.error({ err, jobId: params.jobId }, 'Failed to start data management job');
    throw err;
  }
}

export async function signalPostmortemPublished(postmortemId: string): Promise<void> {
  try {
    const cl = await getTemporalClient();
    const handle = cl.workflow.getHandle(`postmortem-${postmortemId}`);
    await handle.signal('postmortemPublished');
    logger.info({ postmortemId }, 'Sent postmortemPublished signal');
  } catch (err) {
    logger.warn({ err, postmortemId }, 'Could not signal postmortem workflow');
  }
}
