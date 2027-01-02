/* SPDX-License-Identifier: AGPL-3.0-only */
import { config } from '../config';
import { getEmailProvider } from './email-provider';

type ScheduledRunResult = {
  skipped?: boolean;
  reason?: string;
  export_id?: string;
  report_name?: string;
  format?: string;
  filename?: string;
  schedule_email?: string | null;
  content_base64?: string;
};

export async function runScheduledReport(reportDefinitionId: string, tenantId: string): Promise<void> {
  const key = config.engine.automationKey;
  if (!key) throw new Error('CATALOG_AUTOMATION_SHARED_KEY is not configured');

  const res = await fetch(`${config.engine.baseUrl.replace(/\/$/, '')}/api/internal/reports/run-scheduled`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-automation-key': key,
    },
    body: JSON.stringify({
      tenant_id: tenantId,
      report_definition_id: reportDefinitionId,
    }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Scheduled report run failed (${res.status}): ${text.slice(0, 300)}`);
  }

  const result = await res.json() as ScheduledRunResult;
  if (result.skipped || !result.schedule_email || !result.content_base64 || !result.filename) return;

  const provider = getEmailProvider();
  const send = await provider.send({
    to: result.schedule_email,
    subject: `Scheduled report: ${result.report_name || 'Report'}`,
    text: `The scheduled report "${result.report_name || 'Report'}" is attached.`,
    html: null,
    attachments: [{
      filename: result.filename,
      content: Buffer.from(result.content_base64, 'base64'),
      contentType: result.format === 'pdf' ? 'application/pdf' : 'text/csv',
    }],
  });
  if (!send.accepted && send.error && send.error !== 'Email notifications are disabled') {
    throw new Error(send.error);
  }
}
