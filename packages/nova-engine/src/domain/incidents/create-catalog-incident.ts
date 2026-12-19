/* SPDX-License-Identifier: AGPL-3.0-only */
import type { PoolClient } from 'pg';
import { resolveSlaDueAt, startOlaClock } from '../sla';
import { copyCallerDefaults, resolveIncidentAssignment } from './assignment';

export async function insertCatalogIncident(
  client: PoolClient,
  input: {
    requestId: string;
    title: string;
    description: string;
    callerId: string | null;
    impact?: string | null;
    urgency?: string | null;
    assignmentGroupId?: string | null;
    categoryId?: string | null;
    serviceId?: string | null;
    configurationItemId?: string | null;
  },
): Promise<{ id: string; number: string }> {
  const impact = input.impact && ['low', 'medium', 'high'].includes(input.impact) ? input.impact : 'medium';
  const urgency = input.urgency && ['low', 'medium', 'high'].includes(input.urgency) ? input.urgency : 'medium';
  const priorityResult = await client.query(
    'SELECT calculate_priority($1, $2) AS priority',
    [impact, urgency],
  );
  const priority = Number(priorityResult.rows[0]?.priority || 3);
  const seq = await client.query("SELECT nextval('incident_number_seq')");
  const number = `INC${String(seq.rows[0].nextval).padStart(7, '0')}`;
  const defaults = await copyCallerDefaults(client, input.callerId);
  const assignment = await resolveIncidentAssignment(client, {
    categoryId: input.categoryId ?? null,
    serviceId: input.serviceId ?? null,
    configurationItemId: input.configurationItemId ?? null,
    companyId: defaults.company_id,
    priority,
    openedVia: 'catalog',
    requestedGroupId: input.assignmentGroupId ?? null,
  });
  const sla = await resolveSlaDueAt(client, 'incident', {
    priority,
    impact,
    urgency,
    categoryId: input.categoryId ?? null,
    serviceId: input.serviceId ?? null,
  });
  const ola = await startOlaClock(client, assignment.assignment_group_id);
  const inserted = await client.query(
    `INSERT INTO incidents (
       tenant_id, number, request_id, title, description, status, impact, urgency, priority,
       caller_id, assignment_group_id, category_id, service_id, configuration_item_id, opened_via,
       company_id, sla_due_at, response_due_at, sla_definition_id,
       ola_group_id, ola_response_due_at, ola_resolution_due_at, ola_responded_at,
       ola_paused_at, ola_paused_ms
     ) VALUES (
       current_tenant_id(), $1, $2, $3, $4, 'new', $5, $6, $7,
       $8, $9, $10, $11, $12, 'catalog',
       $13, $14, $15, $16, $17, $18, $19, $20, $21, $22
     ) RETURNING id, number`,
    [
      number, input.requestId, input.title, input.description, impact, urgency, priority,
      input.callerId, assignment.assignment_group_id, input.categoryId ?? null,
      input.serviceId ?? null, input.configurationItemId ?? null, defaults.company_id,
      sla.resolutionDueAt, sla.responseDueAt, sla.slaDefinitionId,
      ola.ola_group_id, ola.ola_response_due_at, ola.ola_resolution_due_at, ola.ola_responded_at,
      ola.ola_paused_at, ola.ola_paused_ms,
    ],
  );
  return inserted.rows[0] as { id: string; number: string };
}
