/* SPDX-License-Identifier: AGPL-3.0-only */

const TOKEN = /\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g;
const IMPACT_URGENCY = new Set(['low', 'medium', 'high']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface CatalogFormField {
  name: string;
  label?: string;
  type?: string;
}

export interface CatalogIncidentVarContext {
  requestId: string;
  requestNumber: string;
  notes?: string | null;
  priority?: string | null;
  itemName: string;
  formData: Record<string, unknown>;
  displayValues: Record<string, string>;
  fields?: CatalogFormField[];
}

export interface CatalogIncidentFieldOverrides {
  title?: string;
  description?: string;
  impact?: string;
  urgency?: string;
  configurationItemId?: string;
  serviceId?: string;
  categoryId?: string;
  assignmentGroupId?: string;
}

export function asFormData(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return value as Record<string, unknown>;
}

export function stringifyFormValue(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return value.map((entry) => stringifyFormValue(entry)).filter(Boolean).join(', ');
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export function catalogIncidentTemplateVars(ctx: CatalogIncidentVarContext): Record<string, string> {
  const vars: Record<string, string> = {
    'request.id': ctx.requestId,
    'request.number': ctx.requestNumber,
    'request.notes': ctx.notes?.trim() || '',
    'request.priority': ctx.priority?.trim() || '',
    'item.name': ctx.itemName,
  };
  const fieldNames = new Set([
    ...Object.keys(ctx.formData),
    ...Object.keys(ctx.displayValues),
    ...(ctx.fields || []).map((field) => field.name),
  ]);
  for (const name of fieldNames) {
    const display = ctx.displayValues[name] ?? stringifyFormValue(ctx.formData[name]);
    vars[`request.form_data.${name}`] = display;
    vars[`variables.${name}`] = display;
    vars[name] = display;
  }
  return vars;
}

export function interpolateCatalogTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(TOKEN, (_match, path: string) => vars[path] ?? '');
}

export function incidentOverridesFromCatalogForm(
  fields: CatalogFormField[] | undefined,
  formData: Record<string, unknown>,
  displayValues: Record<string, string>,
): CatalogIncidentFieldOverrides {
  const overrides: CatalogIncidentFieldOverrides = {};
  const named = (name: string) => stringifyFormValue(formData[name]).trim();

  const title = named('title') || named('short_description');
  if (title) overrides.title = title;

  const description = displayValues.description || named('description') || displayValues.details || named('details');
  if (description) overrides.description = description;

  const impact = named('impact').toLowerCase();
  if (IMPACT_URGENCY.has(impact)) overrides.impact = impact;
  const urgency = named('urgency').toLowerCase();
  if (IMPACT_URGENCY.has(urgency)) overrides.urgency = urgency;

  const ci = named('configuration_item_id') || named('ci_id');
  if (UUID.test(ci)) overrides.configurationItemId = ci;
  const serviceId = named('service_id');
  if (UUID.test(serviceId)) overrides.serviceId = serviceId;
  const categoryId = named('category_id');
  if (UUID.test(categoryId)) overrides.categoryId = categoryId;
  const groupId = named('assignment_group_id');
  if (UUID.test(groupId)) overrides.assignmentGroupId = groupId;

  if (!overrides.configurationItemId) {
    for (const field of fields || []) {
      if (field.type !== 'cmdb_ref') continue;
      const value = named(field.name);
      if (UUID.test(value)) {
        overrides.configurationItemId = value;
        break;
      }
    }
  }
  return overrides;
}

export function formatCatalogVariablesBlock(ctx: CatalogIncidentVarContext): string {
  const lines = [`Request ${ctx.requestNumber}`];
  const fields = ctx.fields?.length
    ? ctx.fields
    : Object.keys(ctx.formData).map((name) => ({ name, label: name }));
  for (const field of fields) {
    const value = (ctx.displayValues[field.name] ?? stringifyFormValue(ctx.formData[field.name])).trim();
    if (!value) continue;
    lines.push(`${field.label || field.name}: ${value}`);
  }
  if (ctx.notes?.trim()) lines.push(`Notes: ${ctx.notes.trim()}`);
  if (ctx.priority?.trim()) lines.push(`Priority: ${ctx.priority.trim()}`);
  return lines.join('\n');
}

export function buildCatalogIncidentText(input: {
  templateTitle?: string | null;
  templateDescription?: string | null;
  itemName: string;
  vars: Record<string, string>;
  overrides: CatalogIncidentFieldOverrides;
  variablesBlock: string;
}): { title: string; description: string } {
  const interpolatedTitle = input.templateTitle
    ? interpolateCatalogTemplate(input.templateTitle, input.vars).trim()
    : '';
  const title = interpolatedTitle || input.overrides.title || input.itemName;

  const parts: string[] = [];
  const interpolatedDescription = input.templateDescription
    ? interpolateCatalogTemplate(input.templateDescription, input.vars).trim()
    : '';
  if (interpolatedDescription) parts.push(interpolatedDescription);
  else if (input.overrides.description) parts.push(input.overrides.description);
  else parts.push(`Created from catalog item ${input.itemName}`);

  if (input.overrides.description && interpolatedDescription && input.overrides.description !== interpolatedDescription) {
    parts.push(input.overrides.description);
  }
  if (input.variablesBlock.trim()) parts.push(input.variablesBlock.trim());
  return { title, description: parts.join('\n\n') };
}
