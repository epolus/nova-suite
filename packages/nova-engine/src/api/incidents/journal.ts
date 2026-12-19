/* SPDX-License-Identifier: AGPL-3.0-only */
// ─── Nova Suite – Incident journal services ───
// Plain-argument services (PoolClient + args). No Request/Response.
import type { PoolClient } from 'pg';
import { NotFound } from '../../middleware/errorHandler';
import { enqueueNotificationDispatchStartJob } from '../../temporal/workflow-start-queue';
import { logger } from '../../logger';
import { replyIncidentStatus } from '../../notifications/chat-threads';
import {
  clearPendingAndResumeSla,
  markIncidentResponded,
  markOlaResponded,
} from './sla-helpers';
import { incidentLockedByAcceptedMajorIncident } from '../../domain/incidents/mi-lock';
import { loadUserLocales, renderLocalizedSystemNotice } from '../../notifications/recipient-locale';
import {
  FORBIDDEN_INSUFFICIENT,
  type IncidentActor,
  type IncidentServiceResult,
} from './types';

// ─── GET /api/incidents/:id/journal ───

export async function getJournal(
  client: PoolClient,
  incidentId: string,
): Promise<{ entries: unknown[]; queryMs: number; rowCount: number | null }> {
  const parent = await client.query('SELECT 1 FROM incidents WHERE id = $1', [incidentId]);
  if (parent.rows.length === 0) {
    throw NotFound('Incident not found');
  }
  const queryStart = Date.now();
  const result = await client.query(
    `SELECT j.*, u.display_name AS author_name
       FROM incident_journal j
       JOIN users u ON u.id = j.author_id
       WHERE j.incident_id = $1
       ORDER BY j.created_at DESC`,
    [incidentId],
  );
  const queryMs = Date.now() - queryStart;
  return { entries: result.rows, queryMs, rowCount: result.rowCount };
}

// ─── POST /api/incidents/:id/journal ───

export async function addJournalEntry(
  client: PoolClient,
  actor: IncidentActor,
  incidentId: string,
  body: { entry_type: string; content: string; is_customer_visible?: boolean },
): Promise<IncidentServiceResult<Record<string, unknown>>> {
  const { entry_type, content, is_customer_visible } = body;

  // Verify incident exists and check permissions
  const incident = await client.query(
    `SELECT id, caller_id, number, title, status, resolution_code, pending_reason,
                assigned_to, assignment_group_id, responded_at,
                sla_paused_at, sla_paused_ms, response_due_at, sla_due_at,
                ola_paused_at, ola_paused_ms, ola_response_due_at, ola_resolution_due_at
         FROM incidents
         WHERE id = $1`,
    [incidentId],
  );
  if (incident.rows.length === 0) {
    throw NotFound('Incident not found');
  }

  const isFulfiller = actor.isFulfiller;
  const isCaller = incident.rows[0].caller_id === actor.id;
  const status = String(incident.rows[0].status ?? '');
  if (['closed', 'cancelled'].includes(status) && !actor.isAdmin) {
    return { ok: false, status: 409, error: 'Closed and cancelled incidents are locked' };
  }
  if (!isFulfiller && await incidentLockedByAcceptedMajorIncident(client, incidentId)) {
    return { ok: false, status: 409, error: 'This incident is locked while a major incident is active' };
  }
  if (!isFulfiller && !isCaller) {
    const watcher = await client.query(
      `SELECT list_type FROM incident_watchers WHERE incident_id = $1 AND user_id = $2`,
      [incidentId, actor.id],
    );
    if (watcher.rows.length === 0) return FORBIDDEN_INSUFFICIENT;
  }
  if (!isFulfiller && entry_type === 'work_note') {
    return { ok: false, status: 403, error: 'Work notes require fulfiller access' };
  }

  const result = await client.query(
    `INSERT INTO incident_journal (
          tenant_id, incident_id, author_id, entry_type, content, is_customer_visible
        ) VALUES (
          current_tenant_id(), $1, $2, $3, $4, $5
        ) RETURNING *`,
    [incidentId, actor.id, entry_type, content, is_customer_visible],
  );

  if (entry_type !== 'state_change') {
    enqueueNotificationDispatchStartJob({
      tenantId: actor.tenant_id,
      entityType: 'incident',
      triggerKey: 'incident.commented',
      entityId: incidentId,
      actorUserId: actor.id,
    }).catch(() => {});
    const listType = entry_type === 'work_note' ? 'work_notes' : 'watch';
    const watchers = await client.query(
      `SELECT user_id FROM incident_watchers
        WHERE incident_id = $1 AND list_type = $2 AND user_id <> $3`,
      [incidentId, listType, actor.id],
    );
    const watcherIds = watchers.rows.map((row: { user_id: string }) => row.user_id);
    const watcherLocales = await loadUserLocales(client, watcherIds);
    for (const row of watchers.rows) {
      const locale = watcherLocales.get(row.user_id) || 'en';
      await client.query(
        `INSERT INTO notifications (tenant_id, user_id, type, title, body, entity_type, entity_id)
             VALUES (current_tenant_id(), $1, 'watch', $2, $3, 'incident', $4)`,
        [
          row.user_id,
          renderLocalizedSystemNotice('watch.journal_update', locale, { number: String(incident.rows[0].number) }),
          content.slice(0, 500),
          incidentId,
        ],
      );
    }
  }
  await client.query(`UPDATE incidents SET updated_at = now(), strike_count = CASE WHEN $2 THEN 0 ELSE strike_count END WHERE id = $1`, [
    incidentId,
    isCaller,
  ]);

  // Customer replied while waiting for caller response:
  // move incident back to in_progress and notify current owner.
  if (
    !isFulfiller
    && isCaller
    && entry_type !== 'state_change'
    && incident.rows[0].status === 'pending'
    && (incident.rows[0].pending_reason || incident.rows[0].resolution_code) === 'waiting_for_caller'
  ) {
    await client.query(
      `UPDATE incidents
           SET status = 'in_progress', updated_at = now()
           WHERE id = $1`,
      [incidentId],
    );
    await clearPendingAndResumeSla(client, {
      id: incidentId,
      sla_paused_at: incident.rows[0].sla_paused_at,
      sla_paused_ms: incident.rows[0].sla_paused_ms,
      response_due_at: incident.rows[0].response_due_at,
      sla_due_at: incident.rows[0].sla_due_at,
      ola_paused_at: incident.rows[0].ola_paused_at,
      ola_paused_ms: incident.rows[0].ola_paused_ms,
      ola_response_due_at: incident.rows[0].ola_response_due_at,
      ola_resolution_due_at: incident.rows[0].ola_resolution_due_at,
    });
    await client.query(
      `INSERT INTO incident_journal (tenant_id, incident_id, author_id, entry_type, content)
           VALUES (current_tenant_id(), $1, $2, 'state_change', $3)`,
      [
        incidentId,
        actor.id,
        'Status changed from pending to in_progress after caller response',
      ],
    );
    try {
      await replyIncidentStatus(client, {
        id: incidentId,
        number: String(incident.rows[0].number),
        status: 'in_progress',
      });
    } catch (err) {
      logger.warn({ err, incidentId }, 'Chat status reply failed');
    }

    const assignedTo = incident.rows[0].assigned_to as string | null;
    const assignmentGroupId = incident.rows[0].assignment_group_id as string | null;
    const noticeVars = {
      number: String(incident.rows[0].number),
      title: String(incident.rows[0].title),
    };

    if (assignedTo && assignedTo !== actor.id) {
      const locales = await loadUserLocales(client, [assignedTo]);
      const locale = locales.get(assignedTo) || 'en';
      await client.query(
        `INSERT INTO notifications (tenant_id, user_id, type, title, body, entity_type, entity_id)
             VALUES (current_tenant_id(), $1, 'assignment', $2, $3, 'incident', $4)`,
        [
          assignedTo,
          renderLocalizedSystemNotice('caller.responded', locale, noticeVars),
          renderLocalizedSystemNotice('caller.responded_body', locale, noticeVars),
          incidentId,
        ],
      );
    } else if (assignmentGroupId) {
      const members = await client.query<{ user_id: string }>(
        `SELECT user_id FROM assignment_group_members
          WHERE group_id = $1 AND user_id <> $2`,
        [assignmentGroupId, actor.id],
      );
      const memberIds = members.rows.map((row) => row.user_id);
      const locales = await loadUserLocales(client, memberIds);
      for (const userId of memberIds) {
        const locale = locales.get(userId) || 'en';
        await client.query(
          `INSERT INTO notifications (tenant_id, user_id, type, title, body, entity_type, entity_id)
               VALUES (current_tenant_id(), $1, 'assignment', $2, $3, 'incident', $4)`,
          [
            userId,
            renderLocalizedSystemNotice('caller.responded', locale, noticeVars),
            renderLocalizedSystemNotice('caller.responded_body', locale, noticeVars),
            incidentId,
          ],
        );
      }
    }
  }

  // Detect @mentions and notify mentioned users
  const mentionMatches = content.match(/@([\w.\- ]+)/g);
  if (mentionMatches && mentionMatches.length > 0) {
    const names = [...new Set(mentionMatches.map((m: string) => m.slice(1).trim()))];
    for (const name of names) {
      const mentionedUser = await client.query(
        `SELECT id FROM users WHERE lower(display_name) = lower($1) LIMIT 1`,
        [name],
      );
      if (mentionedUser.rows.length > 0 && mentionedUser.rows[0].id !== actor.id) {
        const mentionedId = mentionedUser.rows[0].id as string;
        const locales = await loadUserLocales(client, [mentionedId]);
        const locale = locales.get(mentionedId) || 'en';
        await client.query(
          `INSERT INTO notifications (tenant_id, user_id, type, title, body, entity_type, entity_id)
               VALUES (current_tenant_id(), $1, 'mention', $2, $3, 'incident', $4)`,
          [
            mentionedId,
            renderLocalizedSystemNotice('mention.journal', locale),
            `${incident.rows[0].number}: ${incident.rows[0].title}`,
            incidentId,
          ],
        );
      }
    }
  }

  // Work note means active processing has started.
  if (entry_type === 'work_note') {
    const current = await client.query(
      `SELECT status, sla_paused_at, sla_paused_ms, response_due_at, sla_due_at, pending_reason,
                  ola_paused_at, ola_paused_ms, ola_response_due_at, ola_resolution_due_at
           FROM incidents WHERE id = $1`,
      [incidentId],
    );
    const status = current.rows[0]?.status as string | undefined;
    if (status && !['in_progress', 'resolved', 'closed', 'cancelled'].includes(status)) {
      await client.query(
        `UPDATE incidents
             SET status = 'in_progress'
             WHERE id = $1`,
        [incidentId],
      );
      await client.query(
        `INSERT INTO incident_journal (tenant_id, incident_id, author_id, entry_type, content)
             VALUES (current_tenant_id(), $1, $2, 'state_change', $3)`,
        [incidentId, actor.id, `Status changed from ${status} to in_progress`],
      );
      try {
        await replyIncidentStatus(client, {
          id: incidentId,
          number: String(incident.rows[0].number),
          status: 'in_progress',
        });
      } catch (err) {
        logger.warn({ err, incidentId }, 'Chat status reply failed');
      }
    }
    if (status === 'pending' || current.rows[0]?.sla_paused_at) {
      await clearPendingAndResumeSla(client, {
        id: incidentId,
        sla_paused_at: current.rows[0]?.sla_paused_at,
        sla_paused_ms: current.rows[0]?.sla_paused_ms,
        response_due_at: current.rows[0]?.response_due_at,
        sla_due_at: current.rows[0]?.sla_due_at,
        ola_paused_at: current.rows[0]?.ola_paused_at,
        ola_paused_ms: current.rows[0]?.ola_paused_ms,
        ola_response_due_at: current.rows[0]?.ola_response_due_at,
        ola_resolution_due_at: current.rows[0]?.ola_resolution_due_at,
      });
    }
  }

  const visibleToCaller = Boolean(is_customer_visible) && entry_type !== 'state_change';
  const workNoteLeavesNew = entry_type === 'work_note' && incident.rows[0].status === 'new';
  if (isFulfiller && !incident.rows[0].responded_at && (visibleToCaller || workNoteLeavesNew)) {
    await markIncidentResponded(client, incidentId);
  }
  if (isFulfiller && (entry_type === 'work_note' || visibleToCaller)) {
    await markOlaResponded(client, incidentId);
  }

  return { ok: true, data: result.rows[0] };
}
