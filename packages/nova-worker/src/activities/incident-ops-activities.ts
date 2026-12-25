/* SPDX-License-Identifier: AGPL-3.0-only */
import { log } from '@temporalio/activity';
import { listTenants, withTenantContext } from '../db';
import { loadUserLocales, renderLocalizedSystemNotice } from './notification-locale';
import { activityHeartbeat } from './activity-context';
import { mapTenants } from '../tenant-pool';

const SCAN_BATCH = 200;

export async function scanIncidentOpsForAllTenants(): Promise<{
  tenants: number;
  inactivity: number;
  strikes: number;
  ola: number;
}> {
  const tenants = await listTenants();
  const results = await mapTenants(tenants, async (tenantId) => {
    activityHeartbeat({ tenantId });
    return withTenantContext(tenantId, async (client) => {
      const settings = await client.query(
        `SELECT strike_count, strike_wait_days, inactivity_hours FROM incident_settings LIMIT 1`,
      );
      const strikeLimit = Number(settings.rows[0]?.strike_count ?? 3);
      const waitDays = Number(settings.rows[0]?.strike_wait_days ?? 1);
      const inactivityHours = Number(settings.rows[0]?.inactivity_hours ?? 48);

      let inactive = 0;
      if (inactivityHours > 0) {
        for (;;) {
          const stale = await client.query(
            `UPDATE incidents
                SET inactivity_notified_at = now()
              WHERE id IN (
                SELECT id FROM incidents
                 WHERE status NOT IN ('resolved', 'closed', 'cancelled')
                   AND updated_at < now() - ($1 || ' hours')::interval
                   AND (inactivity_notified_at IS NULL OR inactivity_notified_at < updated_at)
                 LIMIT ${SCAN_BATCH}
              )
              RETURNING id, number, assigned_to, assignment_group_id, title`,
            [String(inactivityHours)],
          );
          if (stale.rows.length === 0) break;
          inactive += stale.rows.length;
          const assigneeIds = stale.rows
            .map((row) => row.assigned_to as string | null)
            .filter((id): id is string => Boolean(id));
          const locales = await loadUserLocales(client, assigneeIds);
          const userIds: string[] = [];
          const titles: string[] = [];
          const bodies: string[] = [];
          const entityIds: string[] = [];
          for (const row of stale.rows) {
            if (!row.assigned_to) continue;
            userIds.push(String(row.assigned_to));
            titles.push(renderLocalizedSystemNotice('ops.inactivity', locales.get(String(row.assigned_to)) || 'en', { number: String(row.number) }));
            bodies.push(String(row.title ?? ''));
            entityIds.push(String(row.id));
          }
          if (userIds.length > 0) {
            await client.query(
              `INSERT INTO notifications (tenant_id, user_id, type, title, body, entity_type, entity_id)
               SELECT current_tenant_id(), x.user_id, 'sla', x.title, x.body, 'incident', x.entity_id
                 FROM unnest($1::uuid[], $2::text[], $3::text[], $4::uuid[]) AS x(user_id, title, body, entity_id)`,
              [userIds, titles, bodies, entityIds],
            );
          }
          activityHeartbeat({ tenantId, inactive });
          if (stale.rows.length < SCAN_BATCH) break;
        }
      }

      let struck = 0;
      if (strikeLimit > 0) {
        for (;;) {
          const waiting = await client.query(
            `SELECT id, number, strike_count, caller_id
               FROM incidents
              WHERE status = 'pending'
                AND pending_reason = 'waiting_for_caller'
                AND (last_strike_at IS NULL OR last_strike_at < now() - ($1 || ' days')::interval)
              ORDER BY id
              LIMIT ${SCAN_BATCH}`,
            [String(waitDays)],
          );
          if (waiting.rows.length === 0) break;
          for (const row of waiting.rows) {
            const next = Number(row.strike_count ?? 0) + 1;
            if (next >= strikeLimit) {
              await client.query(
                `UPDATE incidents
                    SET status = 'resolved',
                        resolution_notes = COALESCE(resolution_notes, 'Resolved after caller did not respond'),
                        resolved_at = now(),
                        strike_count = $2,
                        last_strike_at = now(),
                        updated_at = now()
                  WHERE id = $1`,
                [row.id, next],
              );
            } else {
              await client.query(
                `UPDATE incidents SET strike_count = $2, last_strike_at = now(), updated_at = now() WHERE id = $1`,
                [row.id, next],
              );
              if (row.caller_id) {
                const locales = await loadUserLocales(client, [String(row.caller_id)]);
                await client.query(
                  `INSERT INTO notifications (tenant_id, user_id, type, title, body, entity_type, entity_id)
                   VALUES (current_tenant_id(), $1, 'assignment', $2, $3, 'incident', $4)`,
                  [
                    row.caller_id,
                    renderLocalizedSystemNotice('ops.waiting_for_reply', locales.get(String(row.caller_id)) || 'en', { number: String(row.number) }),
                    renderLocalizedSystemNotice('ops.waiting_for_reply_body', locales.get(String(row.caller_id)) || 'en'),
                    row.id,
                  ],
                );
              }
            }
            struck += 1;
          }
          activityHeartbeat({ tenantId, struck });
          if (waiting.rows.length < SCAN_BATCH) break;
        }
      }

      let ola = 0;
      for (;;) {
        const olaRows = await client.query(
          `UPDATE incidents
              SET ola_response_breached = CASE
                    WHEN ola_response_due_at IS NOT NULL AND ola_responded_at IS NULL
                         AND ola_paused_at IS NULL AND ola_response_due_at < now() THEN true
                    ELSE ola_response_breached END,
                  ola_resolution_breached = CASE
                    WHEN ola_resolution_due_at IS NOT NULL AND resolved_at IS NULL
                         AND ola_paused_at IS NULL AND ola_resolution_due_at < now() THEN true
                    ELSE ola_resolution_breached END
            WHERE id IN (
              SELECT id FROM incidents
               WHERE status NOT IN ('closed', 'cancelled')
                 AND (
                   (ola_response_due_at IS NOT NULL AND ola_responded_at IS NULL AND ola_paused_at IS NULL AND ola_response_due_at < now() AND ola_response_breached = false)
                   OR (ola_resolution_due_at IS NOT NULL AND resolved_at IS NULL AND ola_paused_at IS NULL AND ola_resolution_due_at < now() AND ola_resolution_breached = false)
                 )
               LIMIT ${SCAN_BATCH}
            )
            RETURNING id`,
        );
        ola += olaRows.rows.length;
        activityHeartbeat({ tenantId, ola });
        if (olaRows.rows.length < SCAN_BATCH) break;
      }

      return { inactive, struck, ola };
    });
  });

  const inactivity = results.reduce((sum, row) => sum + row.inactive, 0);
  const strikes = results.reduce((sum, row) => sum + row.struck, 0);
  const ola = results.reduce((sum, row) => sum + row.ola, 0);
  log.info('Incident ops scan complete', { tenants: tenants.length, inactivity, strikes, ola });
  return { tenants: tenants.length, inactivity, strikes, ola };
}
