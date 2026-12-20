/* SPDX-License-Identifier: AGPL-3.0-only */
import type { PoolClient } from 'pg';
import { enqueueNotificationDispatchStartJob } from '../../temporal/workflow-start-queue';

const OPEN_INCIDENT_STATUSES = new Set(['new', 'assigned', 'in_progress', 'pending']);
const OPEN_TASK_STATUSES = ['pending', 'in_progress'];

export function catalogRequestStatusFromIncident(
  incidentStatus: string,
): 'fulfilled' | 'cancelled' | 'in_progress' | null {
  if (incidentStatus === 'resolved' || incidentStatus === 'closed') return 'fulfilled';
  if (incidentStatus === 'cancelled') return 'cancelled';
  if (OPEN_INCIDENT_STATUSES.has(incidentStatus)) return 'in_progress';
  return null;
}

export async function syncCatalogRequestFromIncident(
  client: PoolClient,
  incidentId: string,
  actorUserId?: string | null,
): Promise<void> {
  const result = await client.query<{
    request_id: string;
    incident_status: string;
    opened_via: string | null;
    request_status: string;
    tenant_id: string;
    creates_incident: boolean;
  }>(
    `SELECT i.request_id,
            i.status::text AS incident_status,
            i.opened_via::text AS opened_via,
            r.status AS request_status,
            r.tenant_id,
            si.creates_incident
       FROM incidents i
       JOIN requests r ON r.id = i.request_id
       JOIN service_items si ON si.id = r.service_item_id
      WHERE i.id = $1`,
    [incidentId],
  );
  const row = result.rows[0];
  if (!row?.request_id) return;
  if (row.opened_via !== 'catalog' && !row.creates_incident) return;

  const openTasks = await client.query<{ n: number }>(
    `SELECT count(*)::int AS n
       FROM request_tasks
      WHERE request_id = $1
        AND status = ANY($2::text[])`,
    [row.request_id, OPEN_TASK_STATUSES],
  );
  if ((openTasks.rows[0]?.n ?? 0) > 0) return;

  const nextStatus = catalogRequestStatusFromIncident(row.incident_status);
  if (!nextStatus) return;

  if (['pending_approval', 'rejected'].includes(row.request_status)) return;
  if (nextStatus === 'in_progress' && !['fulfilled', 'cancelled'].includes(row.request_status)) return;
  if (row.request_status === nextStatus) return;
  if (row.request_status === 'cancelled' && nextStatus === 'fulfilled') return;
  if (row.request_status === 'fulfilled' && nextStatus === 'cancelled') return;

  const updated = await client.query(
    `UPDATE requests
        SET status = $1, updated_at = now()
      WHERE id = $2
        AND status = $3
      RETURNING id`,
    [nextStatus, row.request_id, row.request_status],
  );
  if (updated.rows.length === 0) return;

  if (nextStatus === 'fulfilled' || nextStatus === 'cancelled') {
    enqueueNotificationDispatchStartJob({
      tenantId: row.tenant_id,
      entityType: 'request',
      triggerKey: `request.${nextStatus}`,
      entityId: row.request_id,
      actorUserId: actorUserId ?? null,
    }).catch(() => {});
  }
}
