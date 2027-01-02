/* SPDX-License-Identifier: AGPL-3.0-only */
import { Router, Request, Response, NextFunction } from 'express';
import { db } from '../../data/db';
import { AppError } from '../../middleware/errorHandler';
import { requireAutomationSharedKey } from '../../middleware/automation-key';
import { normalizeComponentConfig } from '../reports/queryCompiler';
import { runComponentOnClient } from '../reports/run';
import {
  exportFilename,
  renderExportBody,
  type ReportExportFormat,
} from '../reports/export-render';

const router = Router();
const SYSTEM_USER_ID = '00000000-0000-0000-0000-000000000000';

type ScheduledReportRow = {
  id: string;
  name: string;
  created_by: string | null;
  components: unknown[];
  schedule_enabled: boolean;
  schedule_format: string;
  schedule_email: string | null;
};

router.post('/reports/run-scheduled', requireAutomationSharedKey, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const tenantId = String(req.body?.tenant_id || '').trim();
    const reportId = String(req.body?.report_definition_id || '').trim();
    if (!tenantId) throw new AppError(400, 'tenant_id is required');
    if (!reportId) throw new AppError(400, 'report_definition_id is required');

    const outcome = await db.withTenantContext(tenantId, SYSTEM_USER_ID, 'admin', async (client) => {
      const reportRes = await client.query<ScheduledReportRow>(
        `SELECT id, name, created_by, components, schedule_enabled, schedule_format, schedule_email
         FROM report_definitions
         WHERE tenant_id = current_tenant_id() AND id = $1`,
        [reportId],
      );
      const report = reportRes.rows[0];
      if (!report) return { skipped: true as const, reason: 'not_found' };
      if (!report.schedule_enabled) return { skipped: true as const, reason: 'disabled' };
      if (!Array.isArray(report.components) || report.components.length === 0) {
        return { skipped: true as const, reason: 'empty' };
      }

      const results: Array<Record<string, unknown>> = [];
      for (const rawComponent of report.components) {
        const component = normalizeComponentConfig(rawComponent);
        const result = await runComponentOnClient(client, component);
        results.push({ component, result });
      }

      const format: ReportExportFormat = report.schedule_format === 'pdf' ? 'pdf' : 'csv';
      const payload = { report_id: report.id, report_name: report.name, results };
      const filename = exportFilename(report.name, format);
      const inserted = await client.query<{ id: string; generated_at: string }>(
        `INSERT INTO report_exports (tenant_id, created_by, report_key, status, row_count, payload, format, filename)
         VALUES (current_tenant_id(), $1, $2, 'completed', $3, $4::jsonb, $5, $6)
         RETURNING id, generated_at`,
        [report.created_by, `definition:${report.id}`, results.length, JSON.stringify(payload), format, filename],
      );

      await client.query(
        `UPDATE report_definitions
         SET last_run_at = now()
         WHERE tenant_id = current_tenant_id() AND id = $1`,
        [report.id],
      );
      await client.query(
        `INSERT INTO report_activity_events (tenant_id, report_definition_id, actor_user_id, action, metadata)
         VALUES (current_tenant_id(), $1, $2, 'report.schedule.run', $3::jsonb)`,
        [report.id, report.created_by, JSON.stringify({ export_id: inserted.rows[0]!.id, format })],
      );

      const body = renderExportBody(payload, format);
      return {
        skipped: false as const,
        export_id: inserted.rows[0]!.id,
        report_name: report.name,
        format,
        filename,
        schedule_email: report.schedule_email,
        content_base64: body.toString('base64'),
      };
    });

    res.json(outcome);
  } catch (err) {
    next(err);
  }
});

export default router;
