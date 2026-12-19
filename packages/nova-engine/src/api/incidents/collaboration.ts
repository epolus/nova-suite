/* SPDX-License-Identifier: AGPL-3.0-only */
import type { PoolClient } from 'pg';
import { AppError, NotFound } from '../../middleware/errorHandler';
import { resolveSlaDueAt } from '../../domain/sla';
import { resolveProblemPriority } from '../../domain/problem-priority';
import { createIncident } from './mutations';
import type { IncidentActor, IncidentServiceResult } from './types';

async function loadIncident(client: PoolClient, incidentId: string) {
  const result = await client.query('SELECT * FROM incidents WHERE id = $1', [incidentId]);
  if (result.rows.length === 0) throw NotFound('Incident not found');
  return result.rows[0] as Record<string, unknown>;
}

export async function listWatchers(client: PoolClient, incidentId: string) {
  await loadIncident(client, incidentId);
  const result = await client.query(
    `SELECT w.user_id, w.list_type, u.display_name, u.email
       FROM incident_watchers w
       JOIN users u ON u.id = w.user_id
      WHERE w.incident_id = $1
      ORDER BY w.list_type, u.display_name`,
    [incidentId],
  );
  return result.rows;
}

export async function addWatcher(
  client: PoolClient,
  incidentId: string,
  userId: string,
  listType: 'watch' | 'work_notes',
) {
  await loadIncident(client, incidentId);
  await client.query(
    `INSERT INTO incident_watchers (tenant_id, incident_id, user_id, list_type)
     VALUES (current_tenant_id(), $1, $2, $3)
     ON CONFLICT DO NOTHING`,
    [incidentId, userId, listType],
  );
  return listWatchers(client, incidentId);
}

export async function removeWatcher(
  client: PoolClient,
  incidentId: string,
  userId: string,
  listType: string,
) {
  await client.query(
    `DELETE FROM incident_watchers WHERE incident_id = $1 AND user_id = $2 AND list_type = $3`,
    [incidentId, userId, listType],
  );
  return listWatchers(client, incidentId);
}

export async function listAffectedCis(client: PoolClient, incidentId: string) {
  const result = await client.query(
    `SELECT a.ci_id, a.role, ci.name, ci.display_name
       FROM incident_affected_cis a
       JOIN configuration_items ci ON ci.id = a.ci_id
      WHERE a.incident_id = $1
      ORDER BY a.role, ci.name`,
    [incidentId],
  );
  return result.rows;
}

export async function addAffectedCi(
  client: PoolClient,
  incidentId: string,
  ciId: string,
  role: 'affected' | 'impacted',
) {
  await loadIncident(client, incidentId);
  await client.query(
    `INSERT INTO incident_affected_cis (tenant_id, incident_id, ci_id, role)
     VALUES (current_tenant_id(), $1, $2, $3)
     ON CONFLICT DO NOTHING`,
    [incidentId, ciId, role],
  );
  return listAffectedCis(client, incidentId);
}

export async function removeAffectedCi(client: PoolClient, incidentId: string, ciId: string, role: string) {
  await client.query(
    `DELETE FROM incident_affected_cis WHERE incident_id = $1 AND ci_id = $2 AND role = $3`,
    [incidentId, ciId, role],
  );
  return listAffectedCis(client, incidentId);
}

export async function listTasks(client: PoolClient, incidentId: string) {
  const result = await client.query(
    `SELECT t.*, ag.name AS assignment_group_name, u.display_name AS assigned_to_name
       FROM incident_tasks t
       LEFT JOIN assignment_groups ag ON ag.id = t.assignment_group_id
       LEFT JOIN users u ON u.id = t.assigned_to
      WHERE t.incident_id = $1
      ORDER BY t.created_at`,
    [incidentId],
  );
  return result.rows;
}

export async function createTask(
  client: PoolClient,
  actor: IncidentActor,
  incidentId: string,
  body: Record<string, unknown>,
) {
  await loadIncident(client, incidentId);
  const title = String(body.title ?? '').trim();
  if (!title) throw new AppError(400, 'title is required');
  const seq = await client.query(`SELECT nextval('incident_task_number_seq') AS n`);
  const number = `ITASK${String(seq.rows[0].n).padStart(7, '0')}`;
  const result = await client.query(
    `INSERT INTO incident_tasks (
       tenant_id, incident_id, number, title, description, priority,
       assignment_group_id, assigned_to, configuration_item_id, created_by
     ) VALUES (
       current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9
     ) RETURNING *`,
    [
      incidentId,
      number,
      title,
      body.description ?? null,
      body.priority ?? 3,
      body.assignment_group_id ?? null,
      body.assigned_to ?? null,
      body.configuration_item_id ?? null,
      actor.id,
    ],
  );
  return result.rows[0];
}

export async function updateTask(
  client: PoolClient,
  incidentId: string,
  taskId: string,
  body: Record<string, unknown>,
) {
  const allowed = ['title', 'description', 'status', 'priority', 'assignment_group_id', 'assigned_to', 'configuration_item_id'];
  const sets: string[] = [];
  const params: unknown[] = [];
  for (const key of allowed) {
    if (body[key] === undefined) continue;
    params.push(body[key]);
    sets.push(`${key} = $${params.length}`);
  }
  if (body.status === 'completed') {
    sets.push('completed_at = now()');
  }
  if (sets.length === 0) throw new AppError(400, 'No task fields to update');
  params.push(taskId, incidentId);
  const result = await client.query(
    `UPDATE incident_tasks SET ${sets.join(', ')}, updated_at = now()
      WHERE id = $${params.length - 1} AND incident_id = $${params.length}
      RETURNING *`,
    params,
  );
  if (result.rows.length === 0) throw NotFound('Incident task not found');
  if (body.status === 'completed' || body.status === 'cancelled') {
    const open = await client.query(
      `SELECT 1 FROM incident_tasks
        WHERE incident_id = $1 AND status IN ('pending', 'in_progress') LIMIT 1`,
      [incidentId],
    );
    if (open.rows.length === 0) {
      await client.query(
        `INSERT INTO incident_journal (tenant_id, incident_id, author_id, entry_type, content)
         VALUES (current_tenant_id(), $1, current_user_id(), 'work_note', 'All incident tasks are complete')`,
        [incidentId],
      );
    }
  }
  return result.rows[0];
}

export async function listChildren(client: PoolClient, incidentId: string) {
  const result = await client.query(
    `SELECT id, number, title, status, priority, caller_id
       FROM incidents WHERE parent_incident_id = $1 ORDER BY created_at`,
    [incidentId],
  );
  return result.rows;
}

export async function listSameCaller(client: PoolClient, incidentId: string) {
  const incident = await loadIncident(client, incidentId);
  if (!incident.caller_id) return [];
  const result = await client.query(
    `SELECT id, number, title, status, priority, created_at
       FROM incidents
      WHERE caller_id = $1 AND id <> $2
      ORDER BY created_at DESC
      LIMIT 15`,
    [incident.caller_id, incidentId],
  );
  return result.rows;
}

export async function copyIncident(
  client: PoolClient,
  actor: IncidentActor,
  incidentId: string,
  asChild: boolean,
) {
  const source = await loadIncident(client, incidentId);
  const created = await createIncident(client, actor, {
    title: asChild ? `Child of ${source.number}: ${source.title}` : `Copy of ${source.number}: ${source.title}`,
    description: source.description,
    impact: source.impact,
    urgency: source.urgency,
    caller_id: source.caller_id,
    assignment_group_id: source.assignment_group_id,
    assigned_to: source.assigned_to,
    service_id: source.service_id,
    configuration_item_id: source.configuration_item_id,
    category_id: source.category_id,
    company_id: source.company_id,
    opened_via: source.opened_via,
    parent_incident_id: asChild ? incidentId : source.parent_incident_id,
  });
  return created.incident;
}

export async function createProblemFromIncident(client: PoolClient, actor: IncidentActor, incidentId: string) {
  const incident = await loadIncident(client, incidentId);
  const seq = await client.query(`SELECT nextval('problem_number_seq') AS n`);
  const number = `PRB${String(seq.rows[0].n).padStart(7, '0')}`;
  const impact = String(incident.impact ?? 'medium');
  const urgency = String(incident.urgency ?? 'medium');
  const priority = await resolveProblemPriority(client, impact, urgency);
  const sla = await resolveSlaDueAt(client, 'problem', {
    priority,
    impact,
    urgency,
    category: (incident.category as string | null) ?? null,
  });
  const created = await client.query(
    `INSERT INTO problems (
       tenant_id, number, title, description, priority, impact, urgency, category, status,
       reported_by, assignment_group_id, affected_ci, sla_due_at, sla_breached
     ) VALUES (
       current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, 'new',
       $8, $9, $10, $11, false
     ) RETURNING *`,
    [
      number,
      incident.title,
      incident.description,
      priority,
      impact,
      urgency,
      incident.category ?? null,
      actor.id,
      incident.assignment_group_id,
      incident.configuration_item_id,
      sla.resolutionDueAt,
    ],
  );
  await client.query(
    `INSERT INTO problem_incidents (tenant_id, problem_id, incident_id, relationship_type)
     VALUES (current_tenant_id(), $2, $1, 'caused_by')
     ON CONFLICT DO NOTHING`,
    [incidentId, created.rows[0].id],
  );
  return created.rows[0];
}

export async function createChangeFromIncident(client: PoolClient, actor: IncidentActor, incidentId: string) {
  const incident = await loadIncident(client, incidentId);
  const type = await client.query(
    `SELECT id FROM change_types WHERE is_active = true ORDER BY name LIMIT 1`,
  );
  if (!type.rows[0]) throw new AppError(400, 'No change type is configured');
  const seq = await client.query(`SELECT nextval('change_number_seq') AS n`);
  const number = `CHG${String(seq.rows[0].n).padStart(7, '0')}`;
  const created = await client.query(
    `INSERT INTO changes (
        tenant_id, number, change_type_id, title, description, reason_for_change,
        implementation_plan, backout_plan, requested_by, assignment_group_id, service_id,
        related_incident_id, impact
      ) VALUES (
        current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12
      ) RETURNING *`,
    [
      number,
      type.rows[0].id,
      incident.title,
      incident.description || incident.title,
      `Raised from incident ${incident.number}`,
      'Implementation plan to be defined during planning.',
      'Backout plan to be defined during planning.',
      actor.id,
      incident.assignment_group_id,
      incident.service_id,
      incidentId,
      incident.impact ?? 'medium',
    ],
  );
  await client.query(
    `UPDATE incidents SET related_change_id = $2, updated_at = now() WHERE id = $1`,
    [incidentId, created.rows[0].id],
  );
  return created.rows[0];
}

export async function createKnowledgeFromIncident(client: PoolClient, actor: IncidentActor, incidentId: string) {
  const incident = await loadIncident(client, incidentId);
  if (!['resolved', 'closed'].includes(String(incident.status))) {
    throw new AppError(400, 'Knowledge can be created from a resolved incident');
  }
  const seq = await client.query(`SELECT nextval('kb_number_seq') AS n`);
  const number = `KB${String(seq.rows[0].n).padStart(7, '0')}`;
  const content = [
    '## Issue',
    '',
    String(incident.description ?? incident.title),
    '',
    '## Environment',
    '',
    '## Cause',
    '',
    '## Resolution',
    String(incident.resolution_notes ?? ''),
  ].join('\n');
  const created = await client.query(
    `INSERT INTO knowledge_articles
       (tenant_id, number, title, content, template_key, version_no, status, author_id)
     VALUES (current_tenant_id(), $1, $2, $3, 'kcs', 1, 'draft', $4)
     RETURNING *`,
    [number, incident.title, content, actor.id],
  );
  await client.query(
    `UPDATE incidents SET knowledge_article_id = $2, updated_at = now() WHERE id = $1`,
    [incidentId, created.rows[0].id],
  );
  return created.rows[0];
}

export async function communicateProblemFix(
  client: PoolClient,
  actor: IncidentActor,
  incidentId: string,
  problemId: string,
): Promise<IncidentServiceResult<{ success: true }>> {
  const problem = await client.query(
    `SELECT number, workaround, permanent_fix FROM problems WHERE id = $1`,
    [problemId],
  );
  if (problem.rows.length === 0) throw NotFound('Problem not found');
  const text = [
    `Update from ${problem.rows[0].number}`,
    problem.rows[0].workaround ? `Workaround: ${problem.rows[0].workaround}` : '',
    problem.rows[0].permanent_fix ? `Fix: ${problem.rows[0].permanent_fix}` : '',
  ].filter(Boolean).join('\n');
  await client.query(
    `INSERT INTO incident_journal (tenant_id, incident_id, author_id, entry_type, content, is_customer_visible)
     VALUES (current_tenant_id(), $1, $2, 'comment', $3, true)`,
    [incidentId, actor.id, text],
  );
  return { ok: true, data: { success: true } };
}

export async function listActiveTemplates(client: PoolClient) {
  const result = await client.query(
    `SELECT * FROM incident_templates WHERE is_active = true ORDER BY name`,
  );
  return result.rows;
}
