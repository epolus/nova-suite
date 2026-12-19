/* SPDX-License-Identifier: AGPL-3.0-only */
// ─── Nova Suite – Incident bulk update service ───
// Plain-argument service (PoolClient + args). No Request/Response.
import type { PoolClient } from 'pg';
import { startOlaClock } from '../../domain/sla';
import { updateIncident } from './mutations';
import type { IncidentActor, IncidentServiceResult } from './types';

export async function bulkUpdate(
  client: PoolClient,
  actor: IncidentActor,
  ids: string[],
  action: string,
  value?: string,
  extras: {
    resolution_notes?: string;
    resolution_code_id?: string;
    closure_category_id?: string;
  } = {},
): Promise<IncidentServiceResult<{ success: true; updated: number }>> {
  if (action === 'close' || action === 'resolve') {
    const notes = extras.resolution_notes?.trim();
    if (!notes) {
      return { ok: false, status: 400, error: 'Resolution notes are required for bulk close or resolve' };
    }
    let updated = 0;
    for (const id of ids) {
      const current = await client.query('SELECT status FROM incidents WHERE id = $1', [id]);
      const status = String(current.rows[0]?.status ?? '');
      if (!status || ['closed', 'cancelled'].includes(status)) continue;
      if (action === 'resolve' || status !== 'resolved') {
        const resolved = await updateIncident(client, actor, id, {
          status: 'resolved',
          resolution_notes: notes,
          resolution_code_id: extras.resolution_code_id,
        });
        if (!resolved.ok) return resolved;
      }
      if (action === 'close') {
        const closed = await updateIncident(client, actor, id, {
          status: 'closed',
          resolution_notes: notes,
          resolution_code_id: extras.resolution_code_id,
          closure_category_id: extras.closure_category_id,
        });
        if (!closed.ok) return closed;
      }
      updated += 1;
    }
    return { ok: true, data: { success: true, updated } };
  }
  if (action === 'assign_group') {
    const ola = await startOlaClock(client, value || null);
    await client.query(
      `UPDATE incidents i
           SET
             assignment_group_id = $1,
             assigned_to = CASE
               WHEN $1::uuid IS NULL THEN i.assigned_to
               WHEN i.assigned_to IS NULL THEN NULL
               WHEN EXISTS (
                 SELECT 1
                 FROM assignment_group_members agm
                 WHERE agm.group_id = $1::uuid
                   AND agm.user_id = i.assigned_to
               ) THEN i.assigned_to
               ELSE NULL
             END,
             ola_group_id = $3,
             ola_response_due_at = $4,
             ola_resolution_due_at = $5,
             ola_responded_at = NULL,
             ola_paused_ms = 0,
             ola_paused_at = CASE
               WHEN $3::uuid IS NULL THEN NULL
               WHEN i.sla_paused_at IS NOT NULL THEN now()
               ELSE NULL
             END,
             updated_at = NOW()
           WHERE i.id = ANY($2::uuid[]) AND i.status NOT IN ('closed', 'cancelled')`,
      [value || null, ids, ola.ola_group_id, ola.ola_response_due_at, ola.ola_resolution_due_at],
    );
    return { ok: true, data: { success: true, updated: ids.length } };
  }
  return { ok: false, status: 400, error: 'Unknown action' };
}
