/* SPDX-License-Identifier: AGPL-3.0-only */
import { log } from '@temporalio/activity';
import { warningReached } from '@nova-suite/shared';
import { listTenants, withTenantContext } from '../db';
import { loadUserLocales, renderLocalizedSystemNotice } from './notification-locale';
import { activityHeartbeat } from './activity-context';
import { mapTenants } from '../tenant-pool';
import { claimSlaNotification } from './incident-activities';

const SCAN_BATCH = 200;

type ScanCounts = {
  tenants: number;
  requestWarnings: number;
  requestBreaches: number;
  taskWarnings: number;
  taskBreaches: number;
};

async function notifyUsers(
  client: { query: (text: string, params?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }> },
  tenantId: string,
  userIds: string[],
  number: string,
  title: string,
  entityType: 'request' | 'task',
  entityId: string,
  key: 'sla.resolution_warning' | 'sla.resolution_breach' | 'sla.response_warning' | 'sla.response_breach',
): Promise<void> {
  const unique = [...new Set(userIds.filter(Boolean))];
  if (unique.length === 0) return;
  const locales = await loadUserLocales(client, unique);
  for (const userId of unique) {
    const locale = locales.get(userId) || 'en';
    await client.query(
      `INSERT INTO notifications (tenant_id, user_id, type, title, body, entity_type, entity_id)
       VALUES ($1, $2, 'sla', $3, $4, $5, $6)`,
      [
        tenantId,
        userId,
        renderLocalizedSystemNotice('sla.in_app_title', locale, { number }),
        renderLocalizedSystemNotice(key, locale, { number, title }),
        entityType === 'task' ? 'request' : 'request',
        entityId,
      ],
    );
  }
}

async function scanTenant(tenantId: string): Promise<Omit<ScanCounts, 'tenants'>> {
  return withTenantContext(tenantId, async (client) => {
    const counts = { requestWarnings: 0, requestBreaches: 0, taskWarnings: 0, taskBreaches: 0 };
    const now = new Date();

    const requests = await client.query(
      `SELECT r.id, r.number, r.status, r.created_at, r.sla_due_at, r.response_due_at,
              r.sla_breached, r.response_breached, r.responded_at, r.sla_paused_at,
              r.requester_id, si.name AS title, sd.warning_pct
         FROM requests r
         JOIN service_items si ON si.id = r.service_item_id
         LEFT JOIN sla_definitions sd ON sd.id = r.sla_definition_id
        WHERE r.status IN ('submitted', 'pending_approval', 'approved', 'in_progress')
          AND r.sla_paused_at IS NULL
          AND (r.sla_due_at IS NOT NULL OR r.response_due_at IS NOT NULL)
        ORDER BY r.sla_due_at NULLS LAST
        LIMIT $1`,
      [SCAN_BATCH],
    );

    for (const row of requests.rows as Array<Record<string, unknown>>) {
      const requestId = String(row.id);
      const number = String(row.number);
      const title = String(row.title || number);
      const warningPct = Number(row.warning_pct ?? 80);
      const startedAt = new Date(String(row.created_at));
      const recipients = [row.requester_id].filter(Boolean).map(String);

      if (row.response_due_at && !row.responded_at && !row.response_breached) {
        const due = new Date(String(row.response_due_at));
        if (now.getTime() >= due.getTime()) {
          await client.query(
            `UPDATE requests SET response_breached = true WHERE id = $1 AND NOT response_breached`,
            [requestId],
          );
          if (await claimSlaNotification(tenantId, 'request', requestId, 'response', 'breach')) {
            await notifyUsers(client, tenantId, recipients, number, title, 'request', requestId, 'sla.response_breach');
          }
          counts.requestBreaches += 1;
        } else if (warningReached(due, startedAt, warningPct, now)) {
          if (await claimSlaNotification(tenantId, 'request', requestId, 'response', 'warning')) {
            await notifyUsers(client, tenantId, recipients, number, title, 'request', requestId, 'sla.response_warning');
            counts.requestWarnings += 1;
          }
        }
      }

      if (row.sla_due_at && !row.sla_breached) {
        const due = new Date(String(row.sla_due_at));
        if (now.getTime() >= due.getTime()) {
          await client.query(
            `UPDATE requests SET sla_breached = true WHERE id = $1 AND NOT sla_breached`,
            [requestId],
          );
          if (await claimSlaNotification(tenantId, 'request', requestId, 'resolution', 'breach')) {
            await notifyUsers(client, tenantId, recipients, number, title, 'request', requestId, 'sla.resolution_breach');
          }
          counts.requestBreaches += 1;
        } else if (warningReached(due, startedAt, warningPct, now)) {
          if (await claimSlaNotification(tenantId, 'request', requestId, 'resolution', 'warning')) {
            await notifyUsers(client, tenantId, recipients, number, title, 'request', requestId, 'sla.resolution_warning');
            counts.requestWarnings += 1;
          }
        }
      }
    }

    const tasks = await client.query(
      `SELECT rt.id, rt.number, rt.name, rt.request_id, rt.started_at, rt.created_at,
              rt.sla_due_at, rt.sla_breached, rt.assigned_to, sd.warning_pct
         FROM request_tasks rt
         LEFT JOIN sla_definitions sd ON sd.id = rt.sla_definition_id
        WHERE rt.status = 'in_progress'
          AND rt.sla_due_at IS NOT NULL
        ORDER BY rt.sla_due_at
        LIMIT $1`,
      [SCAN_BATCH],
    );

    for (const row of tasks.rows as Array<Record<string, unknown>>) {
      const taskId = String(row.id);
      const requestId = String(row.request_id);
      const number = String(row.number);
      const title = String(row.name || number);
      const warningPct = Number(row.warning_pct ?? 80);
      const startedAt = new Date(String(row.started_at || row.created_at));
      const due = new Date(String(row.sla_due_at));
      const recipients = [row.assigned_to].filter(Boolean).map(String);

      if (!row.sla_breached && now.getTime() >= due.getTime()) {
        await client.query(
          `UPDATE request_tasks SET sla_breached = true WHERE id = $1 AND NOT sla_breached`,
          [taskId],
        );
        if (await claimSlaNotification(tenantId, 'task', taskId, 'resolution', 'breach')) {
          await notifyUsers(client, tenantId, recipients, number, title, 'task', requestId, 'sla.resolution_breach');
        }
        counts.taskBreaches += 1;
      } else if (!row.sla_breached && warningReached(due, startedAt, warningPct, now)) {
        if (await claimSlaNotification(tenantId, 'task', taskId, 'resolution', 'warning')) {
          await notifyUsers(client, tenantId, recipients, number, title, 'task', requestId, 'sla.resolution_warning');
          counts.taskWarnings += 1;
        }
      }
    }

    return counts;
  });
}

export async function scanRequestSlaForAllTenants(): Promise<ScanCounts> {
  const tenants = await listTenants();
  const totals: ScanCounts = {
    tenants: tenants.length,
    requestWarnings: 0,
    requestBreaches: 0,
    taskWarnings: 0,
    taskBreaches: 0,
  };
  await mapTenants(tenants, async (tenantId) => {
    activityHeartbeat({ tenantId });
    const counts = await scanTenant(tenantId);
    totals.requestWarnings += counts.requestWarnings;
    totals.requestBreaches += counts.requestBreaches;
    totals.taskWarnings += counts.taskWarnings;
    totals.taskBreaches += counts.taskBreaches;
    log.info('Request SLA scan tenant complete', { tenantId, ...counts });
    return counts;
  });
  return totals;
}
