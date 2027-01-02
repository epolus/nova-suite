/* SPDX-License-Identifier: AGPL-3.0-only */
import type { PoolClient } from 'pg';
import { AppError, NotFound } from '../../middleware/errorHandler';
import { enqueueNotificationDispatchStartJob } from '../../temporal/workflow-start-queue';
import { canRetireKnownError, hasKnownErrorContent } from '../../domain/known-errors';
import {
  assertProblemActionAllowed,
  isProblemLifecycleAction,
  nextStatusForAction,
  resolutionCodeForAction,
  type ProblemLifecycleAction,
} from '../../domain/problem-lifecycle';
import { clearPendingAndResumeSla } from '../incidents/sla-helpers';
import { isChangeEnabledGroup } from '../changes/permissions';
import { resolveSlaDueAt } from '../../domain/sla';
import { upsertCustomFields } from '../../domain/custom-fields';

type Queryable = PoolClient;

export async function writeProblemJournal(
  client: Queryable,
  problemId: string,
  authorId: string,
  entryType: 'comment' | 'work_note' | 'state_change' | 'assignment',
  content: string,
  customerVisible = false,
): Promise<void> {
  await client.query(
    `INSERT INTO problem_journal (tenant_id, problem_id, author_id, entry_type, content, is_customer_visible)
     VALUES (current_tenant_id(), $1, $2, $3, $4, $5)`,
    [problemId, authorId, entryType, content, customerVisible],
  );
}

async function loadProblem(client: Queryable, problemId: string) {
  const row = await client.query(
    `SELECT * FROM problems WHERE id = $1 AND tenant_id = current_tenant_id()`,
    [problemId],
  );
  if (row.rows.length === 0) throw NotFound('Problem not found');
  return row.rows[0] as Record<string, unknown>;
}

export async function linkedChangeCount(client: Queryable, problemId: string): Promise<number> {
  const row = await client.query(
    `SELECT count(*)::int AS c
     FROM changes
     WHERE tenant_id = current_tenant_id()
       AND related_problem_id = $1
       AND status NOT IN ('cancelled', 'rejected')`,
    [problemId],
  );
  return Number(row.rows[0]?.c || 0);
}

async function upsertKnownErrorForProblem(client: Queryable, problem: Record<string, unknown>): Promise<void> {
  const symptoms = String(problem.symptoms || '').trim();
  const workaround = String(problem.workaround || '').trim();
  const rootCause = String(problem.root_cause || '').trim() || null;
  const updated = await client.query(
    `UPDATE known_errors
     SET title = $2,
         symptoms = $3,
         workaround = $4,
         root_cause = COALESCE($5, root_cause),
         is_active = true,
         updated_at = now()
     WHERE id = (
       SELECT id FROM known_errors
       WHERE tenant_id = current_tenant_id()
         AND problem_id = $1
       ORDER BY is_active DESC, updated_at DESC
       LIMIT 1
     )
     RETURNING id`,
    [problem.id, problem.title, symptoms, workaround, rootCause],
  );
  if (updated.rows.length > 0) return;
  const severity = ['low', 'medium', 'high', 'critical'].includes(String(problem.priority))
    ? problem.priority
    : 'medium';
  await client.query(
    `INSERT INTO known_errors
     (tenant_id, problem_id, title, symptoms, workaround, root_cause, severity, is_active)
     VALUES (current_tenant_id(), $1, $2, $3, $4, $5, $6, true)`,
    [problem.id, problem.title, symptoms, workaround, rootCause, severity],
  );
}

async function journalLinkedIncidents(
  client: Queryable,
  actorId: string,
  problemId: string,
  content: string,
): Promise<Array<{ id: string; assigned_to: string | null }>> {
  const incidents = await client.query(
    `SELECT i.id, i.assigned_to, i.caller_id
     FROM problem_incidents pi
     JOIN incidents i ON i.id = pi.incident_id AND i.tenant_id = pi.tenant_id
     WHERE pi.tenant_id = current_tenant_id()
       AND pi.problem_id = $1
       AND i.status NOT IN ('resolved', 'closed', 'cancelled')`,
    [problemId],
  );
  for (const incident of incidents.rows) {
    await client.query(
      `INSERT INTO incident_journal (tenant_id, incident_id, author_id, entry_type, content, is_customer_visible)
       VALUES (current_tenant_id(), $1, $2, 'work_note', $3, true)`,
      [incident.id, actorId, content],
    );
  }
  return incidents.rows;
}

export async function communicateProblemOutcome(
  client: Queryable,
  actor: { id: string; tenantId: string },
  problemId: string,
  kind: 'workaround' | 'fix',
): Promise<{ incident_count: number }> {
  const problem = await loadProblem(client, problemId);
  const text = kind === 'workaround'
    ? String(problem.workaround || '').trim()
    : String(problem.permanent_fix || '').trim();
  if (!text) {
    throw new AppError(400, kind === 'workaround' ? 'Workaround is required' : 'Permanent fix is required');
  }
  const label = kind === 'workaround' ? 'Workaround' : 'Fix';
  const incidents = await journalLinkedIncidents(
    client,
    actor.id,
    problemId,
    `${label} from ${problem.number}:\n${text}`,
  );
  for (const incident of incidents) {
    enqueueNotificationDispatchStartJob({
      tenantId: actor.tenantId,
      entityType: 'incident',
      triggerKey: 'incident.commented',
      entityId: String(incident.id),
      actorUserId: actor.id,
    }).catch(() => {});
  }
  await writeProblemJournal(
    client,
    problemId,
    actor.id,
    'work_note',
    `Communicated ${kind} to ${incidents.length} linked incident(s).`,
  );
  return { incident_count: incidents.length };
}

export async function resolveWaitingIncidents(
  client: Queryable,
  actor: { id: string; tenantId: string },
  problem: Record<string, unknown>,
  notes: string,
): Promise<number> {
  const waiting = await client.query(
    `SELECT i.*
     FROM problem_incidents pi
     JOIN incidents i ON i.id = pi.incident_id AND i.tenant_id = pi.tenant_id
     WHERE pi.tenant_id = current_tenant_id()
       AND pi.problem_id = $1
       AND i.status = 'pending'
       AND i.pending_reason = 'waiting_for_problem'`,
    [problem.id],
  );
  const code = await client.query(
    `SELECT id, code FROM incident_resolution_codes
     WHERE tenant_id = current_tenant_id()
       AND is_active = true
       AND code = 'solved_permanently'
     LIMIT 1`,
  );
  const resolutionCodeId = code.rows[0]?.id ?? null;
  const resolutionCode = code.rows[0]?.code ?? 'solved_permanently';
  for (const incident of waiting.rows) {
    await clearPendingAndResumeSla(client, incident);
    await client.query(
      `UPDATE incidents
       SET status = 'resolved',
           pending_reason = NULL,
           resolution_notes = $2,
           resolution_code = COALESCE(NULLIF(resolution_code, ''), $4),
           resolution_code_id = COALESCE(resolution_code_id, $5),
           resolved_at = COALESCE(resolved_at, now()),
           resolved_by = COALESCE(resolved_by, $3),
           updated_at = now()
       WHERE id = $1`,
      [incident.id, notes, actor.id, resolutionCode, resolutionCodeId],
    );
    await client.query(
      `INSERT INTO incident_journal (tenant_id, incident_id, author_id, entry_type, content, is_customer_visible)
       VALUES (current_tenant_id(), $1, $2, 'state_change', $3, true)`,
      [incident.id, actor.id, notes],
    );
    enqueueNotificationDispatchStartJob({
      tenantId: actor.tenantId,
      entityType: 'incident',
      triggerKey: 'incident.resolved',
      entityId: String(incident.id),
      actorUserId: actor.id,
    }).catch(() => {});
  }
  return waiting.rows.length;
}

async function notifyRiskAccepted(
  client: Queryable,
  actor: { id: string; tenantId: string },
  problem: Record<string, unknown>,
  reason: string,
): Promise<void> {
  const waiting = await client.query(
    `SELECT i.id
     FROM problem_incidents pi
     JOIN incidents i ON i.id = pi.incident_id AND i.tenant_id = pi.tenant_id
     WHERE pi.tenant_id = current_tenant_id()
       AND pi.problem_id = $1
       AND i.status = 'pending'
       AND i.pending_reason = 'waiting_for_problem'`,
    [problem.id],
  );
  const content = `Risk accepted on ${problem.number}: ${reason}`;
  for (const incident of waiting.rows) {
    await client.query(
      `INSERT INTO incident_journal (tenant_id, incident_id, author_id, entry_type, content, is_customer_visible)
       VALUES (current_tenant_id(), $1, $2, 'work_note', $3, false)`,
      [incident.id, actor.id, content],
    );
    enqueueNotificationDispatchStartJob({
      tenantId: actor.tenantId,
      entityType: 'incident',
      triggerKey: 'incident.commented',
      entityId: String(incident.id),
      actorUserId: actor.id,
    }).catch(() => {});
  }
}

async function moveDuplicateIncidents(client: Queryable, fromProblemId: string, toProblemId: string): Promise<void> {
  await client.query(
    `INSERT INTO problem_incidents (tenant_id, problem_id, incident_id, relationship_type)
     SELECT tenant_id, $2, incident_id, relationship_type
     FROM problem_incidents
     WHERE tenant_id = current_tenant_id() AND problem_id = $1
     ON CONFLICT (tenant_id, problem_id, incident_id) DO NOTHING`,
    [fromProblemId, toProblemId],
  );
  await client.query(
    `DELETE FROM problem_incidents
     WHERE tenant_id = current_tenant_id() AND problem_id = $1`,
    [fromProblemId],
  );
}

export async function applyProblemLifecycle(
  client: Queryable,
  actor: { id: string; tenantId: string },
  problemId: string,
  body: {
    action: string;
    duplicate_of_id?: string;
    risk_accepted_reason?: string;
    resolution_notes?: string;
    cancel_reason?: string;
  },
): Promise<Record<string, unknown>> {
  if (!isProblemLifecycleAction(body.action)) throw new AppError(400, 'Unknown lifecycle action');
  const action = body.action as ProblemLifecycleAction;
  const problem = await loadProblem(client, problemId);
  try {
    assertProblemActionAllowed(String(problem.status), action);
  } catch (err) {
    throw new AppError(400, err instanceof Error ? err.message : 'Action not allowed');
  }

  if (action === 'resolve_related_incidents') {
    if (String(problem.resolution_code || '') !== 'fix_applied' && String(problem.status) !== 'resolved' && String(problem.status) !== 'closed') {
      throw new AppError(400, 'Related incidents can be resolved after the problem is fixed');
    }
    const notes = String(problem.permanent_fix || problem.resolution_notes || `Resolved by problem ${problem.number}`).trim();
    const count = await resolveWaitingIncidents(client, actor, problem, `Resolved by problem ${problem.number}. ${notes}`);
    return { ...problem, resolved_incident_count: count };
  }

  if (action === 'identify_root_cause' && !String(problem.root_cause || '').trim()) {
    throw new AppError(400, 'Root cause is required before identifying the root cause');
  }
  if (action === 'mark_known_error' && !hasKnownErrorContent(problem.symptoms, problem.workaround)) {
    throw new AppError(400, 'Symptoms and a workaround are required before marking a problem as a known error');
  }
  if (action === 'resolve') {
    const notes = String(body.resolution_notes || problem.resolution_notes || '').trim();
    if (!notes) throw new AppError(400, 'Resolution notes are required to resolve a problem');
    const changes = await linkedChangeCount(client, problemId);
    if (!String(problem.permanent_fix || '').trim() && changes === 0) {
      throw new AppError(400, 'A permanent fix or a linked change is required before resolving');
    }
    await upsertCustomFields(client, 'problem', problemId, undefined, 'resolve');
  }
  if (action === 'complete') {
    const active = await client.query(
      `SELECT count(*)::int AS c FROM known_errors
       WHERE tenant_id = current_tenant_id() AND problem_id = $1 AND is_active = true`,
      [problemId],
    );
    if (Number(active.rows[0]?.c || 0) > 0) {
      const changes = await linkedChangeCount(client, problemId);
      if (!canRetireKnownError(problem.permanent_fix, changes)) {
        throw new AppError(400, 'A permanent fix or a linked change is required before closing a known error');
      }
    }
  }
  if (action === 'accept_risk' && !String(body.risk_accepted_reason || '').trim()) {
    throw new AppError(400, 'A risk acceptance reason is required');
  }
  if (action === 'duplicate') {
    if (!body.duplicate_of_id) throw new AppError(400, 'duplicate_of_id is required');
    if (body.duplicate_of_id === problemId) throw new AppError(400, 'A problem cannot be a duplicate of itself');
    const original = await client.query(
      `SELECT id, number, status FROM problems WHERE id = $1 AND tenant_id = current_tenant_id()`,
      [body.duplicate_of_id],
    );
    if (original.rows.length === 0) throw new AppError(400, 'Original problem not found');
    if (['closed', 'cancelled'].includes(String(original.rows[0].status))) {
      throw new AppError(400, 'Cannot mark a problem as a duplicate of a closed or cancelled problem');
    }
  }
  if (action === 'cancel' && !String(body.cancel_reason || body.resolution_notes || '').trim()) {
    throw new AppError(400, 'A cancel reason is required');
  }

  const nextStatus = nextStatusForAction(action);
  if (!nextStatus) throw new AppError(400, 'Action does not change status');
  const resolutionCode = action === 'reanalyze' ? null : (resolutionCodeForAction(action) ?? problem.resolution_code ?? null);
  const resolutionNotes = action === 'cancel'
    ? String(body.cancel_reason || body.resolution_notes).trim()
    : action === 'accept_risk'
      ? String(body.risk_accepted_reason).trim()
      : action === 'resolve' || action === 'complete'
        ? String(body.resolution_notes || problem.resolution_notes || '').trim() || problem.resolution_notes
        : problem.resolution_notes;

  const updated = await client.query(
    `UPDATE problems SET
       status = $2::problem_status_enum,
       resolution_code = $3,
       resolution_notes = $4,
       duplicate_of_id = CASE WHEN $5::uuid IS NOT NULL THEN $5::uuid ELSE duplicate_of_id END,
       risk_accepted_reason = CASE WHEN $6::text IS NOT NULL THEN $6 ELSE risk_accepted_reason END,
       confirmed_at = CASE WHEN $7 = 'confirm' THEN now() ELSE confirmed_at END,
       confirmed_by = CASE WHEN $7 = 'confirm' THEN $8::uuid ELSE confirmed_by END,
       resolved_at = CASE
         WHEN $2 IN ('resolved', 'closed') AND resolved_at IS NULL THEN now()
         WHEN $7 = 'reanalyze' THEN NULL
         ELSE resolved_at
       END,
       resolved_by = CASE
         WHEN $2 IN ('resolved', 'closed') AND resolved_by IS NULL THEN $8::uuid
         WHEN $7 = 'reanalyze' THEN NULL
         ELSE resolved_by
       END,
       closed_at = CASE
         WHEN $2 = 'closed' THEN now()
         WHEN $7 = 'reanalyze' THEN NULL
         ELSE closed_at
       END,
       closed_by = CASE
         WHEN $2 = 'closed' THEN $8::uuid
         WHEN $7 = 'reanalyze' THEN NULL
         ELSE closed_by
       END,
       sla_due_at = CASE WHEN $2 IN ('resolved', 'closed', 'cancelled') THEN NULL ELSE sla_due_at END,
       sla_breached = CASE
         WHEN $2 IN ('resolved', 'closed') AND sla_due_at IS NOT NULL AND now() > sla_due_at THEN true
         ELSE sla_breached
       END,
       updated_at = now()
     WHERE id = $1 AND tenant_id = current_tenant_id()
     RETURNING *`,
    [
      problemId,
      nextStatus,
      action === 'reanalyze' ? null : resolutionCode,
      resolutionNotes,
      action === 'duplicate' ? body.duplicate_of_id : null,
      action === 'accept_risk' ? String(body.risk_accepted_reason).trim() : null,
      action,
      actor.id,
    ],
  );
  const updatedProblem = updated.rows[0] as Record<string, unknown>;

  if (action === 'mark_known_error') await upsertKnownErrorForProblem(client, updatedProblem);
  if (action === 'complete' || action === 'accept_risk' || action === 'duplicate' || action === 'cancel') {
    await client.query(
      `UPDATE known_errors SET is_active = false, updated_at = now()
       WHERE tenant_id = current_tenant_id() AND problem_id = $1 AND is_active = true`,
      [problemId],
    );
    await client.query(
      `UPDATE problem_tasks
       SET status = 'completed', completed_at = COALESCE(completed_at, now()), updated_at = now()
       WHERE tenant_id = current_tenant_id()
         AND problem_id = $1
         AND status NOT IN ('completed')`,
      [problemId],
    );
  }
  if (action === 'duplicate' && body.duplicate_of_id) {
    await moveDuplicateIncidents(client, problemId, body.duplicate_of_id);
  }
  if (action === 'resolve') {
    const notes = `Resolved by problem ${updatedProblem.number}. ${String(updatedProblem.resolution_notes || updatedProblem.permanent_fix || '')}`.trim();
    await resolveWaitingIncidents(client, actor, updatedProblem, notes);
    enqueueNotificationDispatchStartJob({
      tenantId: actor.tenantId,
      entityType: 'problem',
      triggerKey: 'problem.resolved',
      entityId: problemId,
      actorUserId: actor.id,
    }).catch(() => {});
  }
  if (action === 'accept_risk') {
    await notifyRiskAccepted(client, actor, updatedProblem, String(body.risk_accepted_reason).trim());
  }
  if (action === 'reanalyze') {
    await client.query(
      `UPDATE problems SET resolution_code = NULL, duplicate_of_id = NULL, risk_accepted_reason = NULL WHERE id = $1`,
      [problemId],
    );
    await client.query(
      `UPDATE known_errors SET is_active = true, updated_at = now()
       WHERE tenant_id = current_tenant_id() AND problem_id = $1`,
      [problemId],
    );
  }

  await writeProblemJournal(
    client,
    problemId,
    actor.id,
    'state_change',
    `Status changed from ${problem.status} to ${nextStatus} via ${action}.`,
  );

  const fresh = await loadProblem(client, problemId);
  return fresh;
}

export async function listProblemChanges(client: Queryable, problemId: string) {
  const rows = await client.query(
    `SELECT id, number, title, status, related_problem_id, updated_at
     FROM changes
     WHERE tenant_id = current_tenant_id() AND related_problem_id = $1
     ORDER BY updated_at DESC`,
    [problemId],
  );
  return rows.rows;
}

export async function createChangeFromProblem(
  client: Queryable,
  actor: { id: string },
  problemId: string,
  kind: 'normal' | 'emergency' = 'normal',
) {
  const problem = await loadProblem(client, problemId);
  const typeName = kind === 'emergency' ? 'emergency' : 'normal';
  let type = await client.query(
    `SELECT id, name FROM change_types
     WHERE tenant_id = current_tenant_id() AND is_active = true AND lower(name) = $1
     LIMIT 1`,
    [typeName],
  );
  if (!type.rows[0]) {
    type = await client.query(
      `SELECT id, name FROM change_types
       WHERE tenant_id = current_tenant_id() AND is_active = true
       ORDER BY name LIMIT 1`,
    );
  }
  if (!type.rows[0]) throw new AppError(400, 'No change type is configured');

  let assignmentGroupId = problem.assignment_group_id ? String(problem.assignment_group_id) : null;
  if (!assignmentGroupId || !(await isChangeEnabledGroup(client, assignmentGroupId))) {
    const fallback = await client.query(
      `SELECT ag.id
       FROM assignment_groups ag
       WHERE ag.tenant_id = current_tenant_id()
         AND ag.is_active = true
       ORDER BY ag.name
       LIMIT 20`,
    );
    assignmentGroupId = null;
    for (const row of fallback.rows) {
      if (await isChangeEnabledGroup(client, String(row.id))) {
        assignmentGroupId = String(row.id);
        break;
      }
    }
  }
  if (!assignmentGroupId) throw new AppError(400, 'No change-enabled assignment group is configured');

  const seq = await client.query(`SELECT nextval('change_number_seq') AS n`);
  const number = `CHG${String(seq.rows[0].n).padStart(7, '0')}`;
  const sla = await resolveSlaDueAt(client, 'change', {
    priority: String(problem.priority || 'medium'),
    impact: String(problem.impact || 'medium'),
    category: (problem.category as string | null) ?? null,
    serviceId: null,
  });
  const created = await client.query(
    `INSERT INTO changes (
        tenant_id, number, change_type_id, title, description, reason_for_change,
        implementation_plan, backout_plan, requested_by, assignment_group_id,
        related_problem_id, impact, priority, sla_due_at, sla_breached
      ) VALUES (
        current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::change_priority_enum, $13, false
      ) RETURNING *`,
    [
      number,
      type.rows[0].id,
      problem.title,
      problem.description || problem.title,
      `Raised from problem ${problem.number}`,
      String(problem.permanent_fix || 'Implementation plan to be defined during planning.'),
      'Backout plan to be defined during planning.',
      actor.id,
      assignmentGroupId,
      problemId,
      problem.impact ?? 'medium',
      problem.priority ?? 'medium',
      sla.resolutionDueAt,
    ],
  );
  if (problem.affected_ci) {
    await client.query(
      `INSERT INTO change_cis (tenant_id, change_id, ci_id)
       VALUES (current_tenant_id(), $1, $2)
       ON CONFLICT DO NOTHING`,
      [created.rows[0].id, problem.affected_ci],
    );
  }
  await writeProblemJournal(
    client,
    problemId,
    actor.id,
    'work_note',
    `Created change ${number} to implement the permanent fix.`,
  );
  return created.rows[0];
}

export async function copyTaskAnalysisToProblem(
  client: Queryable,
  actorId: string,
  problemId: string,
  taskId: string,
) {
  const task = await client.query(
    `SELECT * FROM problem_tasks
     WHERE tenant_id = current_tenant_id() AND problem_id = $1 AND id = $2`,
    [problemId, taskId],
  );
  if (task.rows.length === 0) throw NotFound('Problem task not found');
  const row = task.rows[0];
  const updated = await client.query(
    `UPDATE problems SET
       root_cause = COALESCE(NULLIF($2, ''), root_cause),
       workaround = COALESCE(NULLIF($3, ''), workaround),
       permanent_fix = COALESCE(NULLIF($4, ''), permanent_fix),
       updated_at = now()
     WHERE id = $1 AND tenant_id = current_tenant_id()
     RETURNING *`,
    [problemId, row.cause_notes || '', row.workaround || '', row.proposed_fix || ''],
  );
  await writeProblemJournal(
    client,
    problemId,
    actorId,
    'work_note',
    `Copied analysis from problem task "${row.title}".`,
  );
  return updated.rows[0];
}
