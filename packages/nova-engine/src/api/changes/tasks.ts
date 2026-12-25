/* SPDX-License-Identifier: AGPL-3.0-only */
// Change tasks: phase work items stamped from standard templates or added by hand.
import type { PoolClient } from 'pg';
import { AppError, NotFound } from '../../middleware/errorHandler';
import { paginationMeta, sqlSortDirection } from '../../domain/list-query';
import { canWorkOnChange } from './permissions';
import type { ChangeActor, ChangeTransitionAction } from './types';

export const CHANGE_TASK_PHASES = ['assessment', 'planning', 'implementation', 'review'] as const;
export type ChangeTaskPhase = (typeof CHANGE_TASK_PHASES)[number];
export type ChangeTaskStatus = 'pending' | 'open' | 'in_progress' | 'closed' | 'cancelled';

const PHASE_ORDER: Record<ChangeTaskPhase, number> = {
  assessment: 1,
  planning: 2,
  implementation: 3,
  review: 4,
};

const OPEN_STATUSES = new Set(['pending', 'open', 'in_progress']);

export function isChangeTaskPhase(value: unknown): value is ChangeTaskPhase {
  return CHANGE_TASK_PHASES.includes(value as ChangeTaskPhase);
}

/** Work phase whose tasks gate the change. Approval and request are not task phases. */
export function changeWorkPhase(status: string, stage?: string | null): ChangeTaskPhase | null {
  if (['closed', 'cancelled', 'rejected'].includes(status)) return null;
  if (status === 'approved' || status === 'planning' || status === 'scheduled' || stage === 'planning') {
    return 'planning';
  }
  if (status === 'assessment' || stage === 'assessment') return 'assessment';
  if (status === 'implementing' || status === 'implemented' || stage === 'implementation') return 'implementation';
  if (status === 'reviewing' || stage === 'review') return 'review';
  return null;
}

export function stampedTaskStatus(
  change: { status?: string | null; stage?: string | null },
  phase: ChangeTaskPhase,
): ChangeTaskStatus {
  const current = changeWorkPhase(String(change.status || ''), change.stage);
  if (!current) return 'pending';
  if (PHASE_ORDER[phase] < PHASE_ORDER[current]) return 'cancelled';
  if (phase === current) return 'open';
  return 'pending';
}

/** Phase that must be clear before this action can leave it. */
export function phaseRequiredBeforeAction(action: string, status: string): ChangeTaskPhase | 'any' | null {
  if (action === 'request_approval') return 'assessment';
  if (action === 'start_implementation') return 'planning';
  if (action === 'mark_implemented' || action === 'start_review') return 'implementation';
  if (action === 'close') return 'any';
  if (action === 'schedule' && status === 'planning') return null;
  return null;
}

export function autoActionAfterPhase(
  change: { status?: string | null },
): ChangeTransitionAction | null {
  const status = String(change.status || '');
  if (status === 'assessment') return 'request_approval';
  if (status === 'scheduled') return 'start_implementation';
  if (status === 'implementing') return 'mark_implemented';
  if (status === 'implemented') return 'start_review';
  return null;
}

export function taskIsOpen(status: string): boolean {
  return OPEN_STATUSES.has(status);
}

async function loadChange(client: PoolClient, changeId: string) {
  const res = await client.query(
    `SELECT * FROM changes WHERE tenant_id = current_tenant_id() AND id = $1`,
    [changeId],
  );
  if (res.rows.length === 0) throw NotFound('Change not found');
  return res.rows[0] as Record<string, unknown>;
}

export async function listChangeTasks(client: PoolClient, changeId: string) {
  const rows = await client.query(
    `SELECT t.*, u.display_name AS assigned_to_name, g.name AS assignment_group_name
       FROM change_tasks t
       LEFT JOIN users u ON u.id = t.assigned_to
       LEFT JOIN assignment_groups g ON g.id = t.assignment_group_id
      WHERE t.tenant_id = current_tenant_id()
        AND t.change_id = $1
      ORDER BY CASE t.phase
        WHEN 'assessment' THEN 1
        WHEN 'planning' THEN 2
        WHEN 'implementation' THEN 3
        ELSE 4
      END, t.sort_order, t.created_at`,
    [changeId],
  );
  return rows.rows;
}

export async function countOpenTasks(
  client: PoolClient,
  changeId: string,
  phase?: ChangeTaskPhase,
): Promise<number> {
  const res = await client.query(
    `SELECT count(*)::int AS c
       FROM change_tasks
      WHERE tenant_id = current_tenant_id()
        AND change_id = $1
        AND status IN ('pending', 'open', 'in_progress')
        AND ($2::text IS NULL OR phase = $2)`,
    [changeId, phase ?? null],
  );
  return Number(res.rows[0]?.c || 0);
}

export async function countPhaseTasks(
  client: PoolClient,
  changeId: string,
  phase: ChangeTaskPhase,
): Promise<number> {
  const res = await client.query(
    `SELECT count(*)::int AS c
       FROM change_tasks
      WHERE tenant_id = current_tenant_id()
        AND change_id = $1
        AND phase = $2`,
    [changeId, phase],
  );
  return Number(res.rows[0]?.c || 0);
}

export async function assertTasksAllowAction(
  client: PoolClient,
  changeId: string,
  action: string,
  status: string,
): Promise<void> {
  const required = phaseRequiredBeforeAction(action, status);
  if (!required) return;
  const open = required === 'any'
    ? await countOpenTasks(client, changeId)
    : await countOpenTasks(client, changeId, required);
  if (open > 0) {
    throw new AppError(
      400,
      required === 'any'
        ? 'Close or cancel every change task before closing the change'
        : `Close or cancel every ${required} task before leaving that phase`,
    );
  }
}

export async function filterActionsByOpenTasks(
  client: PoolClient,
  changeId: string,
  status: string,
  actions: ChangeTransitionAction[],
): Promise<ChangeTransitionAction[]> {
  const kept: ChangeTransitionAction[] = [];
  for (const action of actions) {
    const required = phaseRequiredBeforeAction(action, status);
    if (!required) {
      kept.push(action);
      continue;
    }
    const open = required === 'any'
      ? await countOpenTasks(client, changeId)
      : await countOpenTasks(client, changeId, required);
    if (open === 0) kept.push(action);
  }
  return kept;
}

async function nextTaskNumber(client: PoolClient): Promise<string> {
  const seq = await client.query(`SELECT nextval('change_task_number_seq') AS n`);
  return `CTASK${String(seq.rows[0].n).padStart(7, '0')}`;
}

export async function stampTemplateTasks(
  client: PoolClient,
  change: Record<string, unknown>,
): Promise<void> {
  const templateId = change.standard_change_id ? String(change.standard_change_id) : '';
  if (!templateId) return;
  const existing = await client.query(
    `SELECT count(*)::int AS c FROM change_tasks
      WHERE tenant_id = current_tenant_id() AND change_id = $1`,
    [change.id],
  );
  if (Number(existing.rows[0]?.c || 0) > 0) return;

  const templates = await client.query(
    `SELECT phase, title, description, sort_order, assignment_group_id
       FROM standard_change_task_templates
      WHERE tenant_id = current_tenant_id()
        AND standard_change_id = $1
      ORDER BY sort_order, created_at`,
    [templateId],
  );
  for (const row of templates.rows) {
    const phase = String(row.phase) as ChangeTaskPhase;
    const status = stampedTaskStatus(change, phase);
    await client.query(
      `INSERT INTO change_tasks (
         tenant_id, change_id, number, phase, title, description, status, sort_order,
         assignment_group_id, source, completed_at
       ) VALUES (
         current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, 'template',
         CASE WHEN $6 IN ('closed', 'cancelled') THEN now() ELSE NULL END
       )`,
      [
        change.id,
        await nextTaskNumber(client),
        phase,
        row.title,
        row.description || null,
        status,
        row.sort_order || 0,
        row.assignment_group_id || change.assignment_group_id || null,
      ],
    );
  }
}

export async function openTasksForCurrentPhase(
  client: PoolClient,
  change: Record<string, unknown>,
): Promise<void> {
  const phase = changeWorkPhase(String(change.status || ''), String(change.stage || ''));
  if (!phase) return;
  await client.query(
    `UPDATE change_tasks
        SET status = 'open'
      WHERE tenant_id = current_tenant_id()
        AND change_id = $1
        AND phase = $2
        AND status = 'pending'`,
    [change.id, phase],
  );
  const currentOrder = PHASE_ORDER[phase];
  const earlier = CHANGE_TASK_PHASES.filter((item) => PHASE_ORDER[item] < currentOrder);
  if (earlier.length === 0) return;
  await client.query(
    `UPDATE change_tasks
        SET status = 'cancelled',
            completed_at = COALESCE(completed_at, now())
      WHERE tenant_id = current_tenant_id()
        AND change_id = $1
        AND phase = ANY($2::text[])
        AND status IN ('pending', 'open', 'in_progress')`,
    [change.id, earlier],
  );
}

export async function cancelOpenChangeTasks(client: PoolClient, changeId: string): Promise<void> {
  await client.query(
    `UPDATE change_tasks
        SET status = 'cancelled',
            completed_at = COALESCE(completed_at, now())
      WHERE tenant_id = current_tenant_id()
        AND change_id = $1
        AND status IN ('pending', 'open', 'in_progress')`,
    [changeId],
  );
}

export async function createChangeTask(
  client: PoolClient,
  actor: ChangeActor,
  changeId: string,
  body: Record<string, unknown>,
) {
  const change = await loadChange(client, changeId);
  if (!(await canWorkOnChange(client, actor, change))) throw new AppError(403, 'Insufficient permissions');
  if (['closed', 'cancelled'].includes(String(change.status))) {
    throw new AppError(400, 'Tasks cannot be added to a closed or cancelled change');
  }
  const phase = String(body.phase || '');
  if (!isChangeTaskPhase(phase)) throw new AppError(400, 'phase is required');
  const title = String(body.title || '').trim();
  if (!title) throw new AppError(400, 'title is required');
  const status = stampedTaskStatus(change, phase) === 'cancelled' ? 'open' : stampedTaskStatus(change, phase);
  const created = await client.query(
    `INSERT INTO change_tasks (
       tenant_id, change_id, number, phase, title, description, status, sort_order,
       assignment_group_id, assigned_to, source
     ) VALUES (
       current_tenant_id(), $1, $2, $3, $4, $5, $6, COALESCE($7, 0), $8, $9, 'manual'
     ) RETURNING *`,
    [
      changeId,
      await nextTaskNumber(client),
      phase,
      title,
      body.description || null,
      status === 'pending' ? 'pending' : 'open',
      body.sort_order ?? 0,
      body.assignment_group_id || change.assignment_group_id || null,
      body.assigned_to || null,
    ],
  );
  return created.rows[0];
}

const TASK_UPDATE_COLUMNS = new Set([
  'title',
  'description',
  'status',
  'assignment_group_id',
  'assigned_to',
  'close_notes',
  'sort_order',
]);

export async function updateChangeTask(
  client: PoolClient,
  actor: ChangeActor,
  changeId: string,
  taskId: string,
  body: Record<string, unknown>,
) {
  const change = await loadChange(client, changeId);
  if (!(await canWorkOnChange(client, actor, change))) throw new AppError(403, 'Insufficient permissions');
  if (['closed', 'cancelled'].includes(String(change.status))) {
    throw new AppError(400, 'Tasks cannot be changed on a closed or cancelled change');
  }
  const currentRes = await client.query(
    `SELECT * FROM change_tasks
      WHERE tenant_id = current_tenant_id() AND change_id = $1 AND id = $2`,
    [changeId, taskId],
  );
  if (currentRes.rows.length === 0) throw NotFound('Change task not found');
  const current = currentRes.rows[0];
  const nextStatus = body.status !== undefined ? String(body.status) : String(current.status);
  if (body.status !== undefined && !['pending', 'open', 'in_progress', 'closed', 'cancelled'].includes(nextStatus)) {
    throw new AppError(400, 'Invalid task status');
  }
  if (nextStatus === 'closed' || nextStatus === 'in_progress' || nextStatus === 'open') {
    const phase = String(current.phase) as ChangeTaskPhase;
    const workPhase = changeWorkPhase(String(change.status || ''), String(change.stage || ''));
    if (current.status === 'pending' && workPhase !== phase) {
      throw new AppError(400, 'This task stays pending until the change reaches its phase');
    }
  }
  if ((nextStatus === 'closed' || nextStatus === 'cancelled') && current.status !== nextStatus) {
    const notes = body.close_notes !== undefined ? body.close_notes : current.close_notes;
    if (nextStatus === 'closed' && !String(notes || '').trim()) {
      throw new AppError(400, 'Close notes are required to close a change task');
    }
  }

  const sets: string[] = [];
  const vals: unknown[] = [];
  let i = 1;
  for (const [key, value] of Object.entries(body || {})) {
    if (!TASK_UPDATE_COLUMNS.has(key)) continue;
    sets.push(`${key} = $${i++}`);
    vals.push(value);
  }
  if (nextStatus === 'closed' || nextStatus === 'cancelled') {
    sets.push('completed_at = COALESCE(completed_at, now())');
  } else if (body.status !== undefined) {
    sets.push('completed_at = NULL');
  }
  if (sets.length === 0) return current;
  vals.push(changeId, taskId);
  const updated = await client.query(
    `UPDATE change_tasks
        SET ${sets.join(', ')}
      WHERE tenant_id = current_tenant_id()
        AND change_id = $${i}
        AND id = $${i + 1}
      RETURNING *`,
    vals,
  );
  return updated.rows[0];
}

export async function listTemplateTaskTemplates(client: PoolClient, templateId: string) {
  const rows = await client.query(
    `SELECT t.*, g.name AS assignment_group_name
       FROM standard_change_task_templates t
       LEFT JOIN assignment_groups g ON g.id = t.assignment_group_id
      WHERE t.tenant_id = current_tenant_id()
        AND t.standard_change_id = $1
      ORDER BY CASE t.phase
        WHEN 'assessment' THEN 1
        WHEN 'planning' THEN 2
        WHEN 'implementation' THEN 3
        ELSE 4
      END, t.sort_order, t.created_at`,
    [templateId],
  );
  return rows.rows;
}

export async function createTemplateTask(
  client: PoolClient,
  templateId: string,
  body: Record<string, unknown>,
) {
  const parent = await client.query(
    `SELECT 1 FROM standard_changes WHERE tenant_id = current_tenant_id() AND id = $1`,
    [templateId],
  );
  if (parent.rows.length === 0) throw NotFound('Template not found');
  const phase = String(body.phase || '');
  if (!isChangeTaskPhase(phase)) throw new AppError(400, 'phase is required');
  const title = String(body.title || '').trim();
  if (!title) throw new AppError(400, 'title is required');
  const created = await client.query(
    `INSERT INTO standard_change_task_templates (
       tenant_id, standard_change_id, phase, title, description, sort_order, assignment_group_id
     ) VALUES (current_tenant_id(), $1, $2, $3, $4, COALESCE($5, 0), $6)
     RETURNING *`,
    [templateId, phase, title, body.description || null, body.sort_order ?? 0, body.assignment_group_id || null],
  );
  return created.rows[0];
}

export async function updateTemplateTask(
  client: PoolClient,
  templateId: string,
  taskId: string,
  body: Record<string, unknown>,
) {
  const allowed = new Set(['phase', 'title', 'description', 'sort_order', 'assignment_group_id']);
  const sets: string[] = [];
  const vals: unknown[] = [];
  let i = 1;
  for (const [key, value] of Object.entries(body || {})) {
    if (!allowed.has(key)) continue;
    if (key === 'phase' && !isChangeTaskPhase(value)) throw new AppError(400, 'Invalid phase');
    sets.push(`${key} = $${i++}`);
    vals.push(value);
  }
  if (sets.length === 0) throw new AppError(400, 'No task fields to update');
  vals.push(templateId, taskId);
  const updated = await client.query(
    `UPDATE standard_change_task_templates
        SET ${sets.join(', ')}
      WHERE tenant_id = current_tenant_id()
        AND standard_change_id = $${i}
        AND id = $${i + 1}
      RETURNING *`,
    vals,
  );
  if (updated.rows.length === 0) throw NotFound('Task template not found');
  return updated.rows[0];
}

export async function deleteTemplateTask(client: PoolClient, templateId: string, taskId: string) {
  const deleted = await client.query(
    `DELETE FROM standard_change_task_templates
      WHERE tenant_id = current_tenant_id()
        AND standard_change_id = $1
        AND id = $2
      RETURNING id`,
    [templateId, taskId],
  );
  if (deleted.rows.length === 0) throw NotFound('Task template not found');
}

const CHANGE_TASK_STATUSES = new Set(['pending', 'open', 'in_progress', 'closed', 'cancelled']);

const CHANGE_TASK_QUEUE_SORT: Record<string, string> = {
  number: 't.number',
  title: 't.title',
  phase: 't.phase',
  status: 't.status',
  change_number: 'c.number',
  change_title: 'c.title',
  assignment_group_name: 'g.name',
  assigned_to_name: 'u.display_name',
  created_at: 't.created_at',
  updated_at: 't.updated_at',
};

export function buildChangeTaskQueueFilters(
  query: Record<string, unknown>,
  userId: string,
): { conditions: string[]; params: unknown[]; whereClause: string } {
  const conditions: string[] = ['t.tenant_id = current_tenant_id()'];
  const params: unknown[] = [];
  let idx = 1;

  const status = typeof query.status === 'string' ? query.status : '';
  if (status && status !== 'all') {
    if (!CHANGE_TASK_STATUSES.has(status)) throw new AppError(400, 'Invalid task status');
    conditions.push(`t.status = $${idx++}`);
    params.push(status);
  } else if (status !== 'all') {
    conditions.push(`t.status IN ('open', 'in_progress')`);
  }

  const phase = typeof query.phase === 'string' ? query.phase : '';
  if (phase) {
    if (!isChangeTaskPhase(phase)) throw new AppError(400, 'Invalid phase');
    conditions.push(`t.phase = $${idx++}`);
    params.push(phase);
  }

  if (query.assigned_to_me === 'true') {
    conditions.push(`(
      t.assigned_to = $${idx}
      OR (
        t.assigned_to IS NULL
        AND COALESCE(t.assignment_group_id, c.assignment_group_id) IN (
          SELECT group_id FROM assignment_group_members WHERE user_id = $${idx}
        )
      )
      OR (
        t.assigned_to IS NULL
        AND t.assignment_group_id IS NULL
        AND c.assigned_to = $${idx}
      )
    )`);
    params.push(userId);
    idx += 1;
  }

  if (query.my_groups === 'true') {
    conditions.push(`COALESCE(t.assignment_group_id, c.assignment_group_id) IN (
      SELECT group_id FROM assignment_group_members WHERE user_id = $${idx}
    )`);
    params.push(userId);
    idx += 1;
  }

  if (typeof query.search === 'string' && query.search.trim()) {
    conditions.push(`(
      t.number ILIKE $${idx}
      OR t.title ILIKE $${idx}
      OR c.number ILIKE $${idx}
      OR c.title ILIKE $${idx}
    )`);
    params.push(`%${query.search.trim()}%`);
  }

  return { conditions, params, whereClause: `WHERE ${conditions.join(' AND ')}` };
}

const CHANGE_TASK_QUEUE_FROM = `FROM change_tasks t
    JOIN changes c ON c.id = t.change_id
    LEFT JOIN users u ON u.id = t.assigned_to
    LEFT JOIN assignment_groups g ON g.id = COALESCE(t.assignment_group_id, c.assignment_group_id)`;

export async function countChangeTaskQueue(
  client: PoolClient,
  userId: string,
  query: Record<string, unknown>,
): Promise<number> {
  const { params, whereClause } = buildChangeTaskQueueFilters(query, userId);
  const countRes = await client.query(
    `SELECT count(*)::int AS total FROM change_tasks t
     JOIN changes c ON c.id = t.change_id
     ${whereClause}`,
    params,
  );
  return Number(countRes.rows[0]?.total || 0);
}

/** Cross-change task queue. RLS on the parent change still limits visibility. */
export async function listChangeTaskQueue(
  client: PoolClient,
  userId: string,
  query: Record<string, unknown>,
  page: number,
  limit: number,
) {
  const { params, whereClause: where } = buildChangeTaskQueueFilters(query, userId);
  const from = CHANGE_TASK_QUEUE_FROM;

  const total = await countChangeTaskQueue(client, userId, query);
  const sortCol = typeof query.sort_by === 'string' && CHANGE_TASK_QUEUE_SORT[query.sort_by]
    ? CHANGE_TASK_QUEUE_SORT[query.sort_by]
    : 't.updated_at';
  const sortDir = typeof query.sort_by === 'string' ? sqlSortDirection(query.sort_dir) : 'DESC';
  const offset = (page - 1) * limit;
  const listParams = [...params, limit, offset];
  const rows = await client.query(
    `SELECT t.*,
            c.number AS change_number,
            c.title AS change_title,
            c.status AS change_status,
            c.stage AS change_stage,
            u.display_name AS assigned_to_name,
            g.name AS assignment_group_name
       ${from}
       ${where}
       ORDER BY ${sortCol} ${sortDir}, t.created_at DESC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
    listParams,
  );
  return { tasks: rows.rows, pagination: paginationMeta(page, limit, total) };
}

/** One change task with its parent change. RLS on the change still limits visibility. */
export async function getChangeTask(client: PoolClient, taskId: string) {
  const rows = await client.query(
    `SELECT t.*,
            c.number AS change_number,
            c.title AS change_title,
            c.status AS change_status,
            c.stage AS change_stage,
            u.display_name AS assigned_to_name,
            g.name AS assignment_group_name
       FROM change_tasks t
       JOIN changes c ON c.id = t.change_id
       LEFT JOIN users u ON u.id = t.assigned_to
       LEFT JOIN assignment_groups g ON g.id = COALESCE(t.assignment_group_id, c.assignment_group_id)
      WHERE t.tenant_id = current_tenant_id()
        AND t.id = $1`,
    [taskId],
  );
  if (rows.rows.length === 0) throw NotFound('Change task not found');
  return rows.rows[0];
}
