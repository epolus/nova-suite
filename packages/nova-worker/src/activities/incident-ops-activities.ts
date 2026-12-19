/* SPDX-License-Identifier: AGPL-3.0-only */
import { log } from '@temporalio/activity';
import { listTenants, withTenantContext } from '../db';
import { loadUserLocale, renderLocalizedSystemNotice } from './notification-locale';

export async function scanIncidentOpsForAllTenants(): Promise<{
  tenants: number;
  inactivity: number;
  strikes: number;
  ola: number;
}> {
  const tenants = await listTenants();
  let inactivity = 0;
  let strikes = 0;
  let ola = 0;
  for (const tenant of tenants) {
    const result = await withTenantContext(tenant.id, async (client) => {
      const settings = await client.query(
        `SELECT strike_count, strike_wait_days, inactivity_hours FROM incident_settings LIMIT 1`,
      );
      const strikeLimit = Number(settings.rows[0]?.strike_count ?? 3);
      const waitDays = Number(settings.rows[0]?.strike_wait_days ?? 1);
      const inactivityHours = Number(settings.rows[0]?.inactivity_hours ?? 48);

      let inactive = 0;
      if (inactivityHours > 0) {
        const stale = await client.query(
          `UPDATE incidents
              SET inactivity_notified_at = now()
            WHERE status NOT IN ('resolved', 'closed', 'cancelled')
              AND updated_at < now() - ($1 || ' hours')::interval
              AND (inactivity_notified_at IS NULL OR inactivity_notified_at < updated_at)
            RETURNING id, number, assigned_to, assignment_group_id, title`,
          [String(inactivityHours)],
        );
        inactive = stale.rows.length;
        for (const row of stale.rows) {
          if (row.assigned_to) {
            const locale = await loadUserLocale(client, row.assigned_to);
            await client.query(
              `INSERT INTO notifications (tenant_id, user_id, type, title, body, entity_type, entity_id)
               VALUES (current_tenant_id(), $1, 'sla', $2, $3, 'incident', $4)`,
              [
                row.assigned_to,
                renderLocalizedSystemNotice('ops.inactivity', locale, { number: String(row.number) }),
                row.title,
                row.id,
              ],
            );
          }
        }
      }

      let struck = 0;
      if (strikeLimit > 0) {
        const waiting = await client.query(
          `SELECT id, number, strike_count, caller_id
             FROM incidents
            WHERE status = 'pending'
              AND pending_reason = 'waiting_for_caller'
              AND (last_strike_at IS NULL OR last_strike_at < now() - ($1 || ' days')::interval)`,
          [String(waitDays)],
        );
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
              const locale = await loadUserLocale(client, row.caller_id);
              await client.query(
                `INSERT INTO notifications (tenant_id, user_id, type, title, body, entity_type, entity_id)
                 VALUES (current_tenant_id(), $1, 'assignment', $2, $3, 'incident', $4)`,
                [
                  row.caller_id,
                  renderLocalizedSystemNotice('ops.waiting_for_reply', locale, { number: String(row.number) }),
                  renderLocalizedSystemNotice('ops.waiting_for_reply_body', locale),
                  row.id,
                ],
              );
            }
          }
          struck += 1;
        }
      }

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
          WHERE status NOT IN ('closed', 'cancelled')
            AND (
              (ola_response_due_at IS NOT NULL AND ola_responded_at IS NULL AND ola_paused_at IS NULL AND ola_response_due_at < now() AND ola_response_breached = false)
              OR (ola_resolution_due_at IS NOT NULL AND resolved_at IS NULL AND ola_paused_at IS NULL AND ola_resolution_due_at < now() AND ola_resolution_breached = false)
            )
          RETURNING id`,
      );

      return { inactive, struck, ola: olaRows.rows.length };
    });
    inactivity += result.inactive;
    strikes += result.struck;
    ola += result.ola;
  }
  log.info('Incident ops scan complete', { tenants: tenants.length, inactivity, strikes, ola });
  return { tenants: tenants.length, inactivity, strikes, ola };
}
