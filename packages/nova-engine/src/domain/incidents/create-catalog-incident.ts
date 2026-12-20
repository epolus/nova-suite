/* SPDX-License-Identifier: AGPL-3.0-only */
import type { PoolClient } from 'pg';
import { ensureRequestIncidentLink } from '../record-links';
import { resolveSlaDueAt, startOlaClock } from '../sla';
import { copyCallerDefaults, resolveIncidentAssignment } from './assignment';
import {
  asFormData,
  buildCatalogIncidentText,
  catalogIncidentTemplateVars,
  formatCatalogVariablesBlock,
  incidentOverridesFromCatalogForm,
  stringifyFormValue,
  type CatalogFormField,
} from './catalog-incident-vars';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
  const created = inserted.rows[0] as { id: string; number: string };
  await ensureRequestIncidentLink(client, input.requestId, created.id);
  return created;
}

async function lookupName(
  client: PoolClient,
  sql: string,
  id: string,
): Promise<string | null> {
  if (!UUID.test(id)) return null;
  const result = await client.query(sql, [id]);
  const value = result.rows[0]?.label;
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

async function resolveCatalogDisplayValues(
  client: PoolClient,
  fields: CatalogFormField[],
  formData: Record<string, unknown>,
): Promise<Record<string, string>> {
  const display: Record<string, string> = {};
  for (const field of fields) {
    const raw = stringifyFormValue(formData[field.name]).trim();
    if (!raw) continue;
    let label: string | null = null;
    if (field.type === 'user_ref') {
      label = await lookupName(client, 'SELECT display_name AS label FROM users WHERE id = $1', raw);
    } else if (field.type === 'location_ref') {
      label = await lookupName(client, 'SELECT name AS label FROM locations WHERE id = $1', raw);
    } else if (field.type === 'cost_center_ref') {
      label = await lookupName(
        client,
        `SELECT CASE WHEN code IS NULL OR code = '' THEN name ELSE code || ' ' || name END AS label
         FROM cost_centers WHERE id = $1`,
        raw,
      );
    } else if (field.type === 'cmdb_ref') {
      label = await lookupName(
        client,
        'SELECT COALESCE(display_name, name) AS label FROM configuration_items WHERE id = $1',
        raw,
      );
    }
    display[field.name] = label || raw;
  }
  for (const [name, value] of Object.entries(formData)) {
    if (!(name in display)) display[name] = stringifyFormValue(value);
  }
  return display;
}

export async function openCatalogIncidentForRequest(
  client: PoolClient,
  input: {
    request: {
      id: string;
      number: string;
      form_data?: unknown;
      notes?: string | null;
      priority?: string | null;
    };
    serviceItem: {
      name: string;
      creates_incident?: boolean | null;
      incident_template_id?: string | null;
      form_schema?: { fields?: CatalogFormField[] } | null;
    };
    callerId: string | null;
  },
): Promise<{ id: string; number: string } | null> {
  if (!input.serviceItem.creates_incident) return null;

  const existing = await client.query(
    'SELECT id, number FROM incidents WHERE request_id = $1 ORDER BY created_at ASC LIMIT 1',
    [input.request.id],
  );
  if (existing.rows[0]) {
    const found = existing.rows[0] as { id: string; number: string };
    await ensureRequestIncidentLink(client, input.request.id, found.id);
    return found;
  }

  let template: Record<string, unknown> | null = null;
  if (input.serviceItem.incident_template_id) {
    const result = await client.query(
      'SELECT * FROM incident_templates WHERE id = $1 AND is_active = true',
      [input.serviceItem.incident_template_id],
    );
    template = result.rows[0] ?? null;
  }

  const fields = input.serviceItem.form_schema?.fields || [];
  const formData = asFormData(input.request.form_data);
  const displayValues = await resolveCatalogDisplayValues(client, fields, formData);
  const overrides = incidentOverridesFromCatalogForm(fields, formData, displayValues);
  const varCtx = {
    requestId: input.request.id,
    requestNumber: input.request.number,
    notes: input.request.notes ?? null,
    priority: input.request.priority ?? null,
    itemName: input.serviceItem.name,
    formData,
    displayValues,
    fields,
  };
  const text = buildCatalogIncidentText({
    templateTitle: (template?.title as string | null) ?? null,
    templateDescription: (template?.description as string | null) ?? null,
    itemName: input.serviceItem.name,
    vars: catalogIncidentTemplateVars(varCtx),
    overrides,
    variablesBlock: formatCatalogVariablesBlock(varCtx),
  });

  return insertCatalogIncident(client, {
    requestId: input.request.id,
    title: text.title,
    description: text.description,
    callerId: input.callerId,
    impact: overrides.impact ?? (template?.impact as string | null) ?? 'medium',
    urgency: overrides.urgency ?? (template?.urgency as string | null) ?? 'medium',
    assignmentGroupId: overrides.assignmentGroupId ?? (template?.assignment_group_id as string | null) ?? null,
    categoryId: overrides.categoryId ?? (template?.category_id as string | null) ?? null,
    serviceId: overrides.serviceId ?? (template?.service_id as string | null) ?? null,
    configurationItemId: overrides.configurationItemId
      ?? (template?.configuration_item_id as string | null)
      ?? null,
  });
}
