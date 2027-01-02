/* SPDX-License-Identifier: AGPL-3.0-only */
import { Router, Request, Response, NextFunction } from 'express';
import type { PoolClient } from 'pg';
import { authenticate, getRequestClient, releaseTenantClient, setTenantRLS } from '../../middleware/auth';
import { AppError } from '../../middleware/errorHandler';
import {
  hasReportingAdminRole,
  hasReportingCreateRole,
  hasReportingViewRole,
} from '../roles';
import {
  normalizeComponentConfig,
  type ReportComponentConfig,
} from './queryCompiler';
import { recordAuditEvent } from '../../audit/events';
import { attainmentRate, SLA_ATTAINMENT_COLUMNS } from '../../domain/sla-attainment';
import { getClientIp } from '../../middleware/client-ip';
import { runComponentOnClient } from './run';
import {
  contentTypeForFormat,
  exportFilename,
  renderExportBody,
  type ReportExportFormat,
} from './export-render';
import { cancelReportSchedule } from '../../temporal/workflows';
import { enqueueReportScheduleStartJob } from '../../temporal/workflow-start-queue';
import { logger } from '../../logger';

const router = Router();
router.use(authenticate, setTenantRLS, releaseTenantClient);

type ReportScheduleFormat = 'csv' | 'pdf';

type ReportDefinitionRow = {
  id: string;
  tenant_id: string;
  name: string;
  description: string | null;
  is_shared: boolean;
  allowed_roles: string[];
  layout: Record<string, unknown>;
  components: unknown[];
  default_filters: Record<string, unknown>;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
  last_run_at: string | null;
  version: number;
  schedule_enabled: boolean;
  schedule_cron: string;
  schedule_format: ReportScheduleFormat;
  schedule_email: string | null;
};

const MAX_COMPONENTS_PER_REPORT = 24;
const DEFINITION_COLUMNS = `
  id, tenant_id, name, description, is_shared, allowed_roles,
  layout, components, default_filters, created_by, updated_by,
  created_at, updated_at, last_run_at, version,
  schedule_enabled, schedule_cron, schedule_format, schedule_email
`;

function requestClient(req: Request): PoolClient {
  return getRequestClient(req) as PoolClient;
}

function normalizeRole(role: string): string {
  return role.trim().toLowerCase();
}

function normalizeRolesArray(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  return Array.from(
    new Set(
      input
        .map((item) => String(item).trim().toLowerCase())
        .filter(Boolean),
    ),
  );
}

function ensureReportingView(req: Request): void {
  if (!hasReportingViewRole(req)) throw new AppError(403, 'Insufficient permissions to view reports');
}

function ensureReportingCreate(req: Request): void {
  if (!hasReportingCreateRole(req)) throw new AppError(403, 'Insufficient permissions to create reports');
}

function canViewReport(definition: ReportDefinitionRow, req: Request): boolean {
  const roles = normalizeRolesArray(req.user?.roles ?? []);
  if (hasReportingAdminRole(req)) return true;
  if (definition.created_by && definition.created_by === req.user?.id) return true;
  if (!definition.is_shared) return false;
  if (definition.allowed_roles.length === 0) return true;
  return definition.allowed_roles.some((role) => roles.includes(normalizeRole(role)));
}

function canManageReport(definition: ReportDefinitionRow, req: Request): boolean {
  if (hasReportingAdminRole(req)) return true;
  return !!definition.created_by && definition.created_by === req.user?.id;
}

function normalizeCron(value: unknown): string {
  const cron = String(value || '').trim() || '0 6 * * *';
  if (cron.length > 64 || !/^[A-Za-z0-9*,\-/#]+(?: [A-Za-z0-9*,\-/#]+){4}$/.test(cron)) {
    throw new AppError(400, 'schedule_cron must be a 5-field cron expression');
  }
  return cron;
}

function normalizeScheduleFormat(value: unknown): ReportScheduleFormat {
  const format = String(value || 'csv').trim().toLowerCase();
  if (format !== 'csv' && format !== 'pdf') throw new AppError(400, 'schedule_format must be csv or pdf');
  return format;
}

function normalizeScheduleEmail(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  const email = String(value).trim();
  if (!email) return null;
  if (email.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AppError(400, 'schedule_email must be a valid email address');
  }
  return email;
}

function parseExportFormat(value: unknown, fallback: ReportExportFormat = 'json'): ReportExportFormat {
  const format = String(value || fallback).trim().toLowerCase();
  if (format === 'json' || format === 'csv' || format === 'pdf') return format;
  throw new AppError(400, 'format must be json, csv, or pdf');
}

async function syncReportSchedule(tenantId: string, report: ReportDefinitionRow): Promise<void> {
  try {
    if (report.schedule_enabled) {
      await enqueueReportScheduleStartJob({
        tenantId,
        reportDefinitionId: report.id,
        cronSchedule: report.schedule_cron,
      });
      return;
    }
    await cancelReportSchedule(report.id);
  } catch (err) {
    logger.warn({ err, reportId: report.id }, 'Could not sync report schedule');
  }
}

async function appendReportActivity(
  req: Request,
  action: string,
  metadata: Record<string, unknown>,
  reportDefinitionId?: string | null,
): Promise<void> {
  const client = requestClient(req);
  await client.query(
    `INSERT INTO report_activity_events (tenant_id, report_definition_id, actor_user_id, action, metadata)
     VALUES (current_tenant_id(), $1, $2, $3, $4::jsonb)`,
    [reportDefinitionId || null, req.user!.id, action, JSON.stringify(metadata)],
  );
  await recordAuditEvent({
    tenantId: req.user!.tenant_id,
    actorUserId: req.user!.id,
    category: 'reports',
    action,
    entityType: reportDefinitionId ? 'report_definition' : 'reporting',
    entityId: reportDefinitionId || null,
    clientIp: getClientIp(req),
    metadata,
  });
}

async function runComponentPreview(
  req: Request,
  component: ReportComponentConfig,
): Promise<Record<string, unknown>> {
  return runComponentOnClient(requestClient(req), component);
}

async function loadDefinition(client: PoolClient, reportId: string): Promise<ReportDefinitionRow | undefined> {
  const row = await client.query<ReportDefinitionRow>(
    `SELECT ${DEFINITION_COLUMNS}
     FROM report_definitions
     WHERE tenant_id = current_tenant_id() AND id = $1`,
    [reportId],
  );
  return row.rows[0];
}

router.get('/kpis', async (req: Request, res: Response, next: NextFunction) => {
  try {
    ensureReportingView(req);
    const client = requestClient(req);
    const [incident, change, request, problem] = await Promise.all([
      client.query(
        `SELECT
           count(*) FILTER (WHERE status NOT IN ('closed','cancelled'))::int AS open_count,
           count(*) FILTER (WHERE sla_breached = true AND status NOT IN ('closed','cancelled'))::int AS sla_breached,
           avg(EXTRACT(EPOCH FROM (COALESCE(resolved_at, now()) - created_at)) / 3600)::numeric(10,2) AS mttr_hours,
           ${SLA_ATTAINMENT_COLUMNS}
         FROM incidents
         WHERE tenant_id = current_tenant_id()`,
      ),
      client.query(
        `SELECT
           count(*) FILTER (WHERE status = 'closed')::int AS closed_count,
           count(*) FILTER (WHERE status = 'closed' AND success = true)::int AS successful_count,
           count(*) FILTER (WHERE status = 'closed' AND success = false)::int AS failed_count,
           avg(actual_downtime_minutes - planned_downtime_minutes)
             FILTER (
               WHERE status = 'closed'
                 AND actual_downtime_minutes IS NOT NULL
                 AND planned_downtime_minutes IS NOT NULL
             )::numeric(10,2) AS downtime_variance_minutes
         FROM changes
         WHERE tenant_id = current_tenant_id()`,
      ),
      client.query(
        `SELECT
           count(*) FILTER (WHERE status NOT IN ('fulfilled', 'cancelled'))::int AS open_count,
           avg(EXTRACT(EPOCH FROM (now() - created_at)) / 3600)::numeric(10,2) AS backlog_age_hours
         FROM requests
         WHERE tenant_id = current_tenant_id()`,
      ),
      client.query(
        `SELECT count(*) FILTER (WHERE status NOT IN ('resolved', 'closed', 'cancelled'))::int AS open_count
         FROM problems
         WHERE tenant_id = current_tenant_id()`,
      ),
    ]);

    const closedCount = Number(change.rows[0]?.closed_count || 0);
    const successfulCount = Number(change.rows[0]?.successful_count || 0);
    const changeSuccessRate = closedCount > 0 ? Number((successfulCount / closedCount).toFixed(4)) : null;
    const varianceRaw = change.rows[0]?.downtime_variance_minutes;
    const incidentRow = incident.rows[0] || {};
    const responseMet = Number(incidentRow.response_met || 0);
    const responseBreached = Number(incidentRow.response_breached || 0);
    const resolutionMet = Number(incidentRow.resolution_met || 0);
    const resolutionBreached = Number(incidentRow.resolution_breached || 0);
    const pauseAdjusted = incidentRow.pause_adjusted_mttr_hours;

    res.json({
      incidents: {
        ...incidentRow,
        open_count: Number(incidentRow.open_count || 0),
        sla_breached: Number(incidentRow.sla_breached || 0),
        mttr_hours: incidentRow.mttr_hours == null ? null : Number(incidentRow.mttr_hours),
        response_met: responseMet,
        response_breached: responseBreached,
        resolution_met: resolutionMet,
        resolution_breached: resolutionBreached,
        response_attainment: attainmentRate(responseMet, responseBreached),
        resolution_attainment: attainmentRate(resolutionMet, resolutionBreached),
        pause_adjusted_mttr_hours: pauseAdjusted == null ? null : Number(pauseAdjusted),
      },
      changes: {
        ...change.rows[0],
        success_rate: changeSuccessRate,
        downtime_variance_minutes: varianceRaw == null ? null : Number(varianceRaw),
      },
      requests: request.rows[0],
      problems: problem.rows[0],
    });
  } catch (err) {
    next(err);
  }
});

router.get('/definitions', async (req: Request, res: Response, next: NextFunction) => {
  try {
    ensureReportingView(req);
    const client = requestClient(req);
    const roles = normalizeRolesArray(req.user?.roles ?? []);
    const isAdmin = hasReportingAdminRole(req);
    const rows = await client.query<ReportDefinitionRow>(
      `SELECT
         rd.id, rd.tenant_id, rd.name, rd.description, rd.is_shared,
         rd.allowed_roles, rd.layout, rd.components, rd.default_filters,
         rd.created_by, rd.updated_by, rd.created_at, rd.updated_at, rd.last_run_at, rd.version,
         rd.schedule_enabled, rd.schedule_cron, rd.schedule_format, rd.schedule_email
       FROM report_definitions rd
       WHERE rd.tenant_id = current_tenant_id()
         AND (
           $1::boolean = true
           OR rd.created_by = $2
           OR (
             rd.is_shared = true
             AND (
               cardinality(rd.allowed_roles) = 0
               OR rd.allowed_roles && $3::text[]
             )
           )
         )
       ORDER BY rd.updated_at DESC`,
      [isAdmin, req.user!.id, roles],
    );

    res.json({
      reports: rows.rows.map((row: ReportDefinitionRow) => ({
        ...row,
        can_edit: canManageReport(row, req),
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/definitions', async (req: Request, res: Response, next: NextFunction) => {
  try {
    ensureReportingCreate(req);
    const client = requestClient(req);
    const name = String(req.body?.name || '').trim();
    if (!name) throw new AppError(400, 'name is required');
    const description = req.body?.description ? String(req.body.description).trim() : null;
    const isShared = Boolean(req.body?.is_shared);
    const allowedRoles = isShared ? normalizeRolesArray(req.body?.allowed_roles) : [];
    const layout = req.body?.layout && typeof req.body.layout === 'object' ? req.body.layout : {};
    const defaultFilters = req.body?.default_filters && typeof req.body.default_filters === 'object'
      ? req.body.default_filters
      : {};
    const rawComponents = Array.isArray(req.body?.components) ? req.body.components : [];
    if (rawComponents.length > MAX_COMPONENTS_PER_REPORT) {
      throw new AppError(400, `A report can have at most ${MAX_COMPONENTS_PER_REPORT} components`);
    }
    const components = rawComponents.map((component: unknown) => normalizeComponentConfig(component));
    const scheduleEnabled = Boolean(req.body?.schedule_enabled);
    const scheduleCron = normalizeCron(req.body?.schedule_cron);
    const scheduleFormat = normalizeScheduleFormat(req.body?.schedule_format);
    const scheduleEmail = normalizeScheduleEmail(req.body?.schedule_email);

    const inserted = await client.query<ReportDefinitionRow>(
      `INSERT INTO report_definitions (
         tenant_id, name, description, is_shared, allowed_roles, layout,
         components, default_filters, created_by, updated_by,
         schedule_enabled, schedule_cron, schedule_format, schedule_email
       )
       VALUES (
         current_tenant_id(), $1, $2, $3, $4::text[], $5::jsonb,
         $6::jsonb, $7::jsonb, $8, $8,
         $9, $10, $11, $12
       )
       RETURNING ${DEFINITION_COLUMNS}`,
      [
        name,
        description,
        isShared,
        allowedRoles,
        JSON.stringify(layout),
        JSON.stringify(components),
        JSON.stringify(defaultFilters),
        req.user!.id,
        scheduleEnabled,
        scheduleCron,
        scheduleFormat,
        scheduleEmail,
      ],
    );

    await appendReportActivity(req, 'report.definition.create', {
      report_name: name,
      is_shared: isShared,
      component_count: components.length,
    }, inserted.rows[0]!.id);

    await syncReportSchedule(req.user!.tenant_id, inserted.rows[0]!);
    res.status(201).json({ report: inserted.rows[0] });
  } catch (err) {
    next(err);
  }
});

router.get('/definitions/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    ensureReportingView(req);
    const client = requestClient(req);
    const report = await loadDefinition(client, String(req.params.id));
    if (!report) throw new AppError(404, 'Report definition not found');
    if (!canViewReport(report, req)) throw new AppError(403, 'You cannot access this report');
    res.json({ report, can_edit: canManageReport(report, req) });
  } catch (err) {
    next(err);
  }
});

router.patch('/definitions/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    ensureReportingCreate(req);
    const reportId = String(req.params.id);
    const client = requestClient(req);
    const current = await loadDefinition(client, reportId);
    if (!current) throw new AppError(404, 'Report definition not found');
    if (!canManageReport(current, req)) throw new AppError(403, 'You cannot modify this report');

    const sets: string[] = [];
    const values: unknown[] = [];
    let idx = 1;

    if (req.body?.name !== undefined) {
      const name = String(req.body.name || '').trim();
      if (!name) throw new AppError(400, 'name cannot be empty');
      sets.push(`name = $${idx++}`);
      values.push(name);
    }
    if (req.body?.description !== undefined) {
      sets.push(`description = $${idx++}`);
      values.push(req.body.description ? String(req.body.description).trim() : null);
    }
    if (req.body?.is_shared !== undefined) {
      sets.push(`is_shared = $${idx++}`);
      values.push(Boolean(req.body.is_shared));
    }
    if (req.body?.allowed_roles !== undefined) {
      sets.push(`allowed_roles = $${idx++}::text[]`);
      values.push(normalizeRolesArray(req.body.allowed_roles));
    }
    if (req.body?.layout !== undefined) {
      if (!req.body.layout || typeof req.body.layout !== 'object') {
        throw new AppError(400, 'layout must be an object');
      }
      sets.push(`layout = $${idx++}::jsonb`);
      values.push(JSON.stringify(req.body.layout));
    }
    if (req.body?.default_filters !== undefined) {
      if (!req.body.default_filters || typeof req.body.default_filters !== 'object') {
        throw new AppError(400, 'default_filters must be an object');
      }
      sets.push(`default_filters = $${idx++}::jsonb`);
      values.push(JSON.stringify(req.body.default_filters));
    }
    if (req.body?.components !== undefined) {
      if (!Array.isArray(req.body.components)) {
        throw new AppError(400, 'components must be an array');
      }
      if (req.body.components.length > MAX_COMPONENTS_PER_REPORT) {
        throw new AppError(400, `A report can have at most ${MAX_COMPONENTS_PER_REPORT} components`);
      }
      const components = req.body.components.map((component: unknown) => normalizeComponentConfig(component));
      sets.push(`components = $${idx++}::jsonb`);
      values.push(JSON.stringify(components));
    }
    if (req.body?.schedule_enabled !== undefined) {
      sets.push(`schedule_enabled = $${idx++}`);
      values.push(Boolean(req.body.schedule_enabled));
    }
    if (req.body?.schedule_cron !== undefined) {
      sets.push(`schedule_cron = $${idx++}`);
      values.push(normalizeCron(req.body.schedule_cron));
    }
    if (req.body?.schedule_format !== undefined) {
      sets.push(`schedule_format = $${idx++}`);
      values.push(normalizeScheduleFormat(req.body.schedule_format));
    }
    if (req.body?.schedule_email !== undefined) {
      sets.push(`schedule_email = $${idx++}`);
      values.push(normalizeScheduleEmail(req.body.schedule_email));
    }

    if (sets.length === 0) {
      res.json({ report: current });
      return;
    }
    sets.push(`updated_by = $${idx++}`);
    values.push(req.user!.id);
    sets.push('version = version + 1');

    values.push(reportId);
    const updateRes = await client.query<ReportDefinitionRow>(
      `UPDATE report_definitions
       SET ${sets.join(', ')}
       WHERE tenant_id = current_tenant_id() AND id = $${idx}
       RETURNING ${DEFINITION_COLUMNS}`,
      values,
    );

    await appendReportActivity(req, 'report.definition.update', {
      report_id: reportId,
      updated_fields: Object.keys(req.body || {}),
    }, reportId);

    await syncReportSchedule(req.user!.tenant_id, updateRes.rows[0]!);
    res.json({ report: updateRes.rows[0] });
  } catch (err) {
    next(err);
  }
});

router.delete('/definitions/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    ensureReportingCreate(req);
    const client = requestClient(req);
    const current = await loadDefinition(client, String(req.params.id));
    if (!current) throw new AppError(404, 'Report definition not found');
    if (!canManageReport(current, req)) throw new AppError(403, 'You cannot delete this report');

    await appendReportActivity(req, 'report.definition.delete', {
      report_id: current.id,
      report_name: current.name,
    }, current.id);

    await client.query(
      'DELETE FROM report_definitions WHERE tenant_id = current_tenant_id() AND id = $1',
      [req.params.id],
    );

    try {
      await cancelReportSchedule(current.id);
    } catch (err) {
      logger.warn({ err, reportId: current.id }, 'Could not cancel report schedule');
    }

    res.status(204).send();
  } catch (err) {
    next(err);
  }
});

router.post('/preview', async (req: Request, res: Response, next: NextFunction) => {
  try {
    ensureReportingView(req);
    const component = normalizeComponentConfig(req.body?.component);
    const preview = await runComponentPreview(req, component);
    await appendReportActivity(req, 'report.component.preview', {
      component_type: component.type,
      dataset: component.dataset,
    }, null);
    res.json({ preview });
  } catch (err) {
    next(err);
  }
});

router.post('/definitions/:id/run', async (req: Request, res: Response, next: NextFunction) => {
  try {
    ensureReportingView(req);
    const reportId = String(req.params.id);
    const client = requestClient(req);
    const report = await loadDefinition(client, reportId);
    if (!report) throw new AppError(404, 'Report definition not found');
    if (!canViewReport(report, req)) throw new AppError(403, 'You cannot access this report');
    if (!Array.isArray(report.components)) {
      throw new AppError(400, 'Report definition has invalid components');
    }

    const results: Array<Record<string, unknown>> = [];
    for (const rawComponent of report.components) {
      const component = normalizeComponentConfig(rawComponent);
      const result = await runComponentPreview(req, component);
      results.push({
        component,
        result,
      });
    }

    await client.query(
      `UPDATE report_definitions
       SET last_run_at = now(), updated_by = $1
       WHERE tenant_id = current_tenant_id() AND id = $2`,
      [req.user!.id, reportId],
    );

    await appendReportActivity(req, 'report.definition.run', {
      report_id: reportId,
      component_count: results.length,
    }, reportId);

    res.json({
      report: {
        id: report.id,
        name: report.name,
        description: report.description,
        layout: report.layout,
      },
      results,
    });
  } catch (err) {
    next(err);
  }
});

async function buildExportPayload(
  req: Request,
  reportDefinitionId: string,
  reportKey: string,
): Promise<{ exportKey: string; rows: unknown[]; payload: Record<string, unknown>; reportName: string }> {
  const client = requestClient(req);
  if (reportDefinitionId) {
    const report = await loadDefinition(client, reportDefinitionId);
    if (!report) throw new AppError(404, 'Report definition not found');
    if (!canViewReport(report, req)) throw new AppError(403, 'You cannot export this report');
    if (!Array.isArray(report.components) || report.components.length === 0) {
      throw new AppError(400, 'Report has no components to export');
    }
    const results: Array<Record<string, unknown>> = [];
    for (const rawComponent of report.components) {
      const component = normalizeComponentConfig(rawComponent);
      const result = await runComponentPreview(req, component);
      results.push({ component, result });
    }
    return {
      exportKey: `definition:${report.id}`,
      rows: results,
      payload: { report_id: report.id, report_name: report.name, results },
      reportName: report.name,
    };
  }
  if (reportKey === 'incidents.sla') {
    const r = await client.query(
      `SELECT number, title, status, priority, sla_due_at, sla_breached, created_at
       FROM incidents
       WHERE tenant_id = current_tenant_id()
       ORDER BY created_at DESC
       LIMIT 1000`,
    );
    return { exportKey: reportKey, rows: r.rows, payload: { rows: r.rows }, reportName: 'incidents-sla' };
  }
  if (reportKey === 'changes.success') {
    const r = await client.query(
      `SELECT number, title, status, success, failure_category,
              planned_downtime_minutes, actual_downtime_minutes,
              risk_level, scheduled_start, scheduled_end, created_at
       FROM changes
       WHERE tenant_id = current_tenant_id()
       ORDER BY created_at DESC
       LIMIT 1000`,
    );
    return { exportKey: reportKey, rows: r.rows, payload: { rows: r.rows }, reportName: 'changes-success' };
  }
  throw new AppError(400, 'Unsupported report_key');
}

router.post('/exports', async (req: Request, res: Response, next: NextFunction) => {
  try {
    ensureReportingView(req);
    const client = requestClient(req);
    const reportDefinitionId = String(req.body?.report_definition_id || '').trim();
    const reportKey = String(req.body?.report_key || '').trim();
    if (!reportDefinitionId && !reportKey) {
      throw new AppError(400, 'Either report_definition_id or report_key is required');
    }
    if (reportKey && !hasReportingCreateRole(req)) {
      throw new AppError(403, 'Insufficient permissions to create reports');
    }

    const format = parseExportFormat(req.body?.format, 'csv');
    const built = await buildExportPayload(req, reportDefinitionId, reportKey);
    const filename = exportFilename(built.reportName, format);

    const inserted = await client.query(
      `INSERT INTO report_exports (tenant_id, created_by, report_key, status, row_count, payload, format, filename)
       VALUES (current_tenant_id(), $1, $2, 'completed', $3, $4::jsonb, $5, $6)
       RETURNING id, generated_at`,
      [req.user!.id, built.exportKey, built.rows.length, JSON.stringify(built.payload), format, filename],
    );

    await appendReportActivity(req, 'report.export.create', {
      report_key: built.exportKey,
      row_count: built.rows.length,
      format,
      source_definition_id: reportDefinitionId || null,
    }, reportDefinitionId || null);

    res.status(201).json({
      export: {
        id: inserted.rows[0].id,
        report_key: built.exportKey,
        row_count: built.rows.length,
        generated_at: inserted.rows[0].generated_at,
        format,
        filename,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get('/exports', async (req: Request, res: Response, next: NextFunction) => {
  try {
    ensureReportingView(req);
    const client = requestClient(req);
    const rows = await client.query(
      `SELECT id, report_key, status, row_count, generated_at, created_by, format, filename
       FROM report_exports
       WHERE tenant_id = current_tenant_id()
       ORDER BY generated_at DESC
       LIMIT 100`,
    );
    res.json({ exports: rows.rows });
  } catch (err) {
    next(err);
  }
});

router.get('/exports/:id/download', async (req: Request, res: Response, next: NextFunction) => {
  try {
    ensureReportingView(req);
    const client = requestClient(req);
    const exportId = String(req.params.id);
    const row = await client.query<{
      id: string;
      report_key: string;
      payload: unknown;
      format: string | null;
      filename: string | null;
    }>(
      `SELECT id, report_key, payload, format, filename
       FROM report_exports
       WHERE tenant_id = current_tenant_id() AND id = $1`,
      [exportId],
    );
    const exportRow = row.rows[0];
    if (!exportRow) throw new AppError(404, 'Report export not found');

    const format = parseExportFormat(req.query.format || exportRow.format || 'csv', 'csv');
    const payload = exportRow.payload;
    const payloadRecord = payload && typeof payload === 'object' ? payload as Record<string, unknown> : {};
    const reportName = typeof payloadRecord.report_name === 'string' ? payloadRecord.report_name : exportRow.report_key;
    const filename = exportRow.filename && format === (exportRow.format || format)
      ? exportRow.filename
      : exportFilename(reportName, format);
    const body = renderExportBody(payload, format);

    res.setHeader('Content-Type', contentTypeForFormat(format));
    res.setHeader('Content-Disposition', `attachment; filename="${filename.replace(/"/g, '')}"`);
    res.send(body);
  } catch (err) {
    next(err);
  }
});

router.get('/activity', async (req: Request, res: Response, next: NextFunction) => {
  try {
    ensureReportingView(req);
    const client = requestClient(req);
    const reportDefinitionId = String(req.query.report_definition_id || '').trim();
    const limitRaw = Number.parseInt(String(req.query.limit || '100'), 10);
    const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(limitRaw, 300)) : 100;
    const filters: string[] = ['rae.tenant_id = current_tenant_id()'];
    const values: unknown[] = [];

    if (reportDefinitionId) {
      values.push(reportDefinitionId);
      filters.push(`rae.report_definition_id = $${values.length}`);
    }
    values.push(limit);

    const rows = await client.query(
      `SELECT
         rae.id,
         rae.report_definition_id,
         rd.name AS report_name,
         rae.actor_user_id,
         u.display_name AS actor_name,
         rae.action,
         rae.metadata,
         rae.created_at
       FROM report_activity_events rae
       LEFT JOIN report_definitions rd ON rd.id = rae.report_definition_id
       LEFT JOIN users u ON u.id = rae.actor_user_id
       WHERE ${filters.join(' AND ')}
       ORDER BY rae.created_at DESC
       LIMIT $${values.length}`,
      values,
    );
    res.json({ events: rows.rows });
  } catch (err) {
    next(err);
  }
});

export default router;
