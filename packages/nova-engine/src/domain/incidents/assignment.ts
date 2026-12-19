/* SPDX-License-Identifier: AGPL-3.0-only */
import type { PoolClient } from 'pg';

type Queryable = Pick<PoolClient, 'query'>;

export interface AssignmentContext {
  categoryId?: string | null;
  serviceId?: string | null;
  configurationItemId?: string | null;
  companyId?: string | null;
  priority?: number | null;
  openedVia?: string | null;
  requestedGroupId?: string | null;
  requestedAssigneeId?: string | null;
  fallbackToDesk?: boolean;
}

export interface AssignmentResult {
  assignment_group_id: string | null;
  assigned_to: string | null;
}

export async function copyCallerDefaults(
  client: Queryable,
  callerId: string | null,
): Promise<{ company_id: string | null }> {
  if (!callerId) return { company_id: null };
  const result = await client.query(
    `SELECT company FROM users WHERE id = $1`,
    [callerId],
  );
  return { company_id: (result.rows[0]?.company as string | null) ?? null };
}

export async function resolveIncidentAssignment(
  client: Queryable,
  ctx: AssignmentContext,
): Promise<AssignmentResult> {
  if (ctx.requestedGroupId) {
    return {
      assignment_group_id: ctx.requestedGroupId,
      assigned_to: ctx.requestedAssigneeId ?? null,
    };
  }

  const rules = await client.query(
    `SELECT condition_category_id, condition_service_id, condition_ci_id,
            condition_company_id, condition_priority, condition_opened_via,
            assignment_group_id, assigned_to
       FROM incident_assignment_rules
      WHERE is_active = true
      ORDER BY sort_order ASC, name ASC`,
  );
  for (const rule of rules.rows) {
    if (rule.condition_category_id && rule.condition_category_id !== ctx.categoryId) continue;
    if (rule.condition_service_id && rule.condition_service_id !== ctx.serviceId) continue;
    if (rule.condition_ci_id && rule.condition_ci_id !== ctx.configurationItemId) continue;
    if (rule.condition_company_id && rule.condition_company_id !== ctx.companyId) continue;
    if (rule.condition_priority != null && Number(rule.condition_priority) !== Number(ctx.priority)) continue;
    if (rule.condition_opened_via && rule.condition_opened_via !== ctx.openedVia) continue;
    return {
      assignment_group_id: String(rule.assignment_group_id),
      assigned_to: (rule.assigned_to as string | null) ?? ctx.requestedAssigneeId ?? null,
    };
  }

  if (ctx.configurationItemId) {
    const ci = await client.query(
      `SELECT supported_by FROM configuration_items WHERE id = $1`,
      [ctx.configurationItemId],
    );
    if (ci.rows[0]?.supported_by) {
      return { assignment_group_id: String(ci.rows[0].supported_by), assigned_to: ctx.requestedAssigneeId ?? null };
    }
  }

  if (ctx.serviceId) {
    const svc = await client.query(
      `SELECT assignment_group_id FROM services WHERE id = $1`,
      [ctx.serviceId],
    );
    if (svc.rows[0]?.assignment_group_id) {
      return {
        assignment_group_id: String(svc.rows[0].assignment_group_id),
        assigned_to: ctx.requestedAssigneeId ?? null,
      };
    }
  }

  if (ctx.fallbackToDesk === false) {
    return {
      assignment_group_id: null,
      assigned_to: ctx.requestedAssigneeId ?? null,
    };
  }

  const desk = await client.query(
    `SELECT id, name FROM assignment_groups WHERE is_active = true ORDER BY name`,
  );
  const serviceDesk = desk.rows.find((g: { name: string }) =>
    g.name.toLowerCase().replace(/[^a-z0-9]/g, '') === 'servicedesk',
  );
  return {
    assignment_group_id: serviceDesk?.id ?? desk.rows[0]?.id ?? null,
    assigned_to: ctx.requestedAssigneeId ?? null,
  };
}

export async function applyIncidentTemplate(
  client: Queryable,
  templateId: string | null | undefined,
): Promise<Record<string, unknown> | null> {
  if (!templateId) return null;
  const result = await client.query(
    `SELECT * FROM incident_templates WHERE id = $1 AND is_active = true`,
    [templateId],
  );
  return result.rows[0] ?? null;
}

export async function evaluateMajorIncidentTriggers(
  client: Queryable,
  incident: {
    id: string;
    priority: number;
    impact: string;
    service_id: string | null;
    parent_incident_id?: string | null;
  },
): Promise<'propose' | 'promote' | null> {
  const childCount = await client.query(
    `SELECT count(*)::int AS n FROM incidents WHERE parent_incident_id = $1`,
    [incident.parent_incident_id || incident.id],
  );
  const children = Number(childCount.rows[0]?.n ?? 0);
  const rules = await client.query(
    `SELECT * FROM major_incident_trigger_rules
      WHERE is_active = true
      ORDER BY sort_order ASC, name ASC`,
  );
  for (const rule of rules.rows) {
    if (rule.condition_priority != null && Number(rule.condition_priority) !== Number(incident.priority)) continue;
    if (rule.condition_impact && rule.condition_impact !== incident.impact) continue;
    if (rule.condition_service_id && rule.condition_service_id !== incident.service_id) continue;
    if (rule.min_child_count != null && children < Number(rule.min_child_count)) continue;
    return rule.action === 'promote' ? 'promote' : 'propose';
  }
  return null;
}

export async function maybeCreateMajorIncidentFromTrigger(
  client: Queryable,
  actor: { id: string },
  incident: {
    id: string;
    number: string;
    title: string;
    description: string | null;
    priority: number;
    impact: string;
    urgency: string;
    service_id: string | null;
    parent_incident_id?: string | null;
    assignment_group_id: string | null;
  },
): Promise<void> {
  const trigger = await evaluateMajorIncidentTriggers(client, incident);
  if (!trigger) return;

  const existing = await client.query(
    `SELECT 1 FROM major_incidents
      WHERE primary_incident_id = $1
        AND status::text NOT IN ('cancelled', 'resolved', 'closed')
      LIMIT 1`,
    [incident.id],
  );
  if (existing.rows.length > 0) return;

  const seqResult = await client.query(`SELECT nextval('major_incident_number_seq') AS nextval`);
  const number = `MI${String(seqResult.rows[0].nextval).padStart(7, '0')}`;
  const status = trigger === 'promote' ? 'declared' : 'pending_acceptance';
  const affected = incident.service_id ? [incident.service_id] : [];
  const inserted = await client.query(
    `INSERT INTO major_incidents (
       tenant_id, number, title, description, priority, impact, urgency,
       affected_service_ids, created_by, assigned_team_id, primary_incident_id, status
     ) VALUES (
       current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::major_incident_status_enum
     ) RETURNING id`,
    [
      number,
      incident.title,
      incident.description,
      incident.priority <= 1 ? 1 : 2,
      incident.impact,
      incident.urgency,
      affected,
      actor.id,
      incident.assignment_group_id,
      incident.id,
      status,
    ],
  );
  await client.query(
    `INSERT INTO major_incident_related_incidents (tenant_id, major_incident_id, incident_id, link_reason)
     VALUES (current_tenant_id(), $1, $2, 'Trigger rule')
     ON CONFLICT (major_incident_id, incident_id) DO NOTHING`,
    [inserted.rows[0].id, incident.id],
  );
  await client.query(
    `INSERT INTO incident_journal (tenant_id, incident_id, author_id, entry_type, content)
         VALUES (current_tenant_id(), $1, $2, 'work_note', $3)`,
    [incident.id, actor.id, `Major incident ${number} ${trigger === 'promote' ? 'declared' : 'proposed'} by trigger rule`],
  );
}
