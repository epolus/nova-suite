/* SPDX-License-Identifier: AGPL-3.0-only */
import type { PoolClient } from 'pg';
import type { CreateIncident } from '../schemas';
import { schedulePostCreateAiAssist } from '../../ai/post-create';
import { loadCustomFieldsMap, upsertCustomFields } from '../custom-fields';
import { resolveSlaDueAt, startOlaClock } from '../sla';
import { copyCallerDefaults, resolveIncidentAssignment } from './assignment';
import { resolveOpenedVia } from './opened-via';
import { resolveCategoryAssignment } from '../incident-classification';
import { ensureRequestIncidentLink } from '../record-links';
import {
  enqueueIncidentEscalationStartJob,
  enqueueNotificationDispatchStartJob,
} from '../../temporal/workflow-start-queue';

function normalizeGroupName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export async function createEssIncident(
  client: PoolClient,
  userId: string,
  tenantId: string,
  input: CreateIncident,
): Promise<Record<string, unknown>> {
  const {
    title, description, impact, urgency,
    caller_id, contact_info, request_id,
    category_id, category, subcategory, service_id, configuration_item_id,
  } = input;
  const openedVia = resolveOpenedVia({ forced: 'ess' });
  const caller = caller_id || userId;
  const defaults = await copyCallerDefaults(client, caller);
  const categoryAssignment = await resolveCategoryAssignment(client, category_id ?? null, null);

  const groups = await client.query(
    `SELECT id, name
     FROM assignment_groups
     WHERE is_active = true
     ORDER BY name`,
  );
  const serviceDesk = groups.rows.find(
    (g: { id: string; name: string }) => normalizeGroupName(g.name) === 'servicedesk',
  );
  if (!serviceDesk) {
    throw new Error('Service Desk assignment group not found');
  }

  const priorityResult = await client.query(
    'SELECT calculate_priority($1, $2) AS priority',
    [impact, urgency],
  );
  const priority = priorityResult.rows[0]?.priority || 3;

  const seqResult = await client.query("SELECT nextval('incident_number_seq')");
  const number = `INC${seqResult.rows[0].nextval.toString().padStart(7, '0')}`;

  const assignment = await resolveIncidentAssignment(client, {
    categoryId: categoryAssignment?.category_id ?? null,
    serviceId: service_id ?? null,
    configurationItemId: configuration_item_id ?? null,
    companyId: defaults.company_id,
    priority,
    openedVia,
  });
  const sla = await resolveSlaDueAt(client, 'incident', {
    priority,
    impact,
    urgency,
    category: categoryAssignment?.category ?? category ?? null,
    categoryId: categoryAssignment?.category_id ?? null,
    serviceId: service_id ?? null,
  });
  const ola = await startOlaClock(client, assignment.assignment_group_id || serviceDesk.id);

  const result = await client.query(
    `INSERT INTO incidents (
      tenant_id, number, request_id, title, description,
      status, impact, urgency, priority,
      assigned_to, assignment_group_id, caller_id,
      contact_info, service_id, configuration_item_id,
      category, subcategory, sla_due_at, response_due_at, sla_definition_id,
      ola_group_id, ola_response_due_at, ola_resolution_due_at, ola_responded_at,
      ola_paused_at, ola_paused_ms, opened_via, company_id, category_id
    ) VALUES (
      current_tenant_id(), $1, $2, $3, $4,
      $5, $6, $7, $8,
      $9, $10, $11,
      $12, $13, $14,
      $15, $16, $17, $18, $19,
      $20, $21, $22, $23, $24, $25, $26, $27, $28
    ) RETURNING *`,
    [
      number, request_id || null, title, description || null,
      'new', impact, urgency, priority,
      null, assignment.assignment_group_id || serviceDesk.id, caller,
      contact_info || null, service_id || null, configuration_item_id || null,
      categoryAssignment?.category ?? category ?? null,
      categoryAssignment?.subcategory ?? subcategory ?? null,
      sla.resolutionDueAt, sla.responseDueAt,
      sla.slaDefinitionId,
      ola.ola_group_id, ola.ola_response_due_at, ola.ola_resolution_due_at, ola.ola_responded_at,
      ola.ola_paused_at, ola.ola_paused_ms, openedVia, defaults.company_id,
      categoryAssignment?.category_id ?? null,
    ],
  );

  const incident = result.rows[0];
  if (request_id) {
    await ensureRequestIncidentLink(client, request_id, String(incident.id), userId);
  }

  await client.query(
    `INSERT INTO incident_journal (tenant_id, incident_id, author_id, entry_type, content)
     VALUES (current_tenant_id(), $1, $2, 'state_change', $3)`,
    [incident.id, userId, `Incident created with priority ${priority}`],
  );

  if (sla.resolutionDueAt || sla.responseDueAt) {
    enqueueIncidentEscalationStartJob({
      incidentId: incident.id,
      tenantId,
      priority,
      slaDueAt: sla.resolutionDueAt || sla.responseDueAt!,
      responseDueAt: sla.responseDueAt,
    }).catch(() => {});
  }

  enqueueNotificationDispatchStartJob({
    tenantId,
    entityType: 'incident',
    triggerKey: 'incident.created',
    entityId: incident.id,
    actorUserId: userId,
  }).catch(() => {});

  schedulePostCreateAiAssist({
    tenantId,
    actorUserId: userId,
    incidentId: String(incident.id),
    title,
    description: description || null,
    essChannel: true,
  });

  await upsertCustomFields(
    client,
    'incident',
    String(incident.id),
    input.custom_fields ?? {},
    'create',
  );
  const custom_fields = await loadCustomFieldsMap(client, 'incident', String(incident.id));
  return { ...incident, custom_fields };
}
