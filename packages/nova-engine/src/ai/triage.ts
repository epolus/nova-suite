/* SPDX-License-Identifier: AGPL-3.0-only */
import type { PoolClient } from 'pg';
import { config } from '../config';
import { resolveSlaDueAt } from '../domain/sla';
import { getLlmProvider, isAiProviderConfigured } from './providers';
import { loadTenantAiSettings } from './tenant-ai-settings';
import {
  alignSuggestionToCatalog,
  catalogPromptLines,
  heuristicTriage,
  parseLlmJson,
  type CatalogCategory,
  type TriageSuggestionPayload,
} from './triage-classify';
import type { AiChatMessage } from './types';

export type { ImpactUrgency, TriageSuggestionPayload } from './triage-classify';

export async function loadActiveIncidentCategories(client: PoolClient): Promise<CatalogCategory[]> {
  const result = await client.query<CatalogCategory>(
    `SELECT c.id, c.name, c.parent_id, p.name AS parent_name, c.description
     FROM incident_categories c
     LEFT JOIN incident_categories p ON p.id = c.parent_id
     WHERE c.tenant_id = current_tenant_id()
       AND c.is_active = true
     ORDER BY COALESCE(p.name, c.name), CASE WHEN c.parent_id IS NULL THEN 0 ELSE 1 END, c.name`,
  );
  return result.rows;
}

export async function generateTriageSuggestion(
  categories: CatalogCategory[],
  title: string,
  description: string | null,
): Promise<TriageSuggestionPayload> {
  const fallback = heuristicTriage(title, description, categories);
  if (!config.ai.enabled || !isAiProviderConfigured()) {
    return fallback;
  }

  try {
    const provider = getLlmProvider();
    const messages: AiChatMessage[] = [
      {
        role: 'system',
        content:
          'You are an ITSM triage assistant. Respond with JSON only: '
          + '{"category":string|null,"impact":"low"|"medium"|"high","urgency":"low"|"medium"|"high",'
          + '"sentiment":"positive"|"neutral"|"negative","confidence":0-1}. '
          + 'Impact = business blast radius. Urgency = time sensitivity. '
          + catalogPromptLines(categories),
      },
      {
        role: 'user',
        content: `Title: ${title}\nDescription: ${description ?? '(none)'}`,
      },
    ];
    const result = await provider.chat(messages);
    const parsed = parseLlmJson(result.content);
    return parsed ? alignSuggestionToCatalog(parsed, categories) : fallback;
  } catch {
    return fallback;
  }
}

export async function storeTriageSuggestion(
  client: PoolClient,
  params: {
    incidentId: string;
    tenantId: string;
    suggestion: TriageSuggestionPayload;
  },
): Promise<string> {
  const res = await client.query(
    `INSERT INTO incident_ai_suggestions (
       incident_id, tenant_id, suggested_category, suggested_category_id, suggested_impact, suggested_urgency,
       suggested_tags, sentiment, confidence, raw_json, status
     ) VALUES (
       $1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, 'pending'
     ) RETURNING id`,
    [
      params.incidentId,
      params.tenantId,
      params.suggestion.suggested_category,
      params.suggestion.suggested_category_id,
      params.suggestion.suggested_impact,
      params.suggestion.suggested_urgency,
      params.suggestion.suggested_tags,
      params.suggestion.sentiment,
      params.suggestion.confidence,
      JSON.stringify(params.suggestion.raw_json),
    ],
  );
  return String(res.rows[0].id);
}

async function refreshIncidentSla(
  client: PoolClient,
  incident: Record<string, unknown>,
  updates: Record<string, unknown>,
): Promise<void> {
  const status = String(incident.status ?? '');
  if (['resolved', 'closed', 'cancelled'].includes(status)) return;

  const createdAt = incident.created_at ? new Date(String(incident.created_at)) : new Date();
  const sla = await resolveSlaDueAt(client, 'incident', {
    priority: Number(updates.priority ?? incident.priority),
    impact: String(updates.impact ?? incident.impact ?? 'medium'),
    urgency: String(updates.urgency ?? incident.urgency ?? 'medium'),
    category: (updates.category ?? incident.category ?? null) as string | null,
    categoryId: (updates.category_id ?? incident.category_id ?? null) as string | null,
    serviceId: (incident.service_id ?? null) as string | null,
  }, createdAt);

  const pausedMs = Number(incident.sla_paused_ms ?? 0);
  const extend = (iso: string | null): string | null => {
    if (!iso) return null;
    return new Date(new Date(iso).getTime() + (Number.isFinite(pausedMs) ? pausedMs : 0)).toISOString();
  };
  updates.response_due_at = extend(sla.responseDueAt);
  updates.sla_due_at = extend(sla.resolutionDueAt);
  updates.sla_definition_id = sla.slaDefinitionId;
}

export async function maybeAutoApplyPriority(
  client: PoolClient,
  incidentId: string,
  suggestion: TriageSuggestionPayload,
  actorUserId: string,
): Promise<void> {
  if (!suggestion.suggested_impact || !suggestion.suggested_urgency) return;

  const existing = await client.query(
    `SELECT impact, urgency, priority, category, category_id, service_id, status, created_at, sla_paused_ms
     FROM incidents WHERE id = $1`,
    [incidentId],
  );
  const incident = existing.rows[0] as Record<string, unknown> | undefined;
  if (!incident) return;

  const priorityResult = await client.query(
    'SELECT calculate_priority($1, $2) AS priority',
    [suggestion.suggested_impact, suggestion.suggested_urgency],
  );
  const priority = priorityResult.rows[0]?.priority;
  if (!priority) return;

  const updates: Record<string, unknown> = {
    impact: suggestion.suggested_impact,
    urgency: suggestion.suggested_urgency,
    priority,
  };
  await refreshIncidentSla(client, incident, updates);

  const setClauses = Object.keys(updates).map((key, index) => `${key} = $${index + 2}`);
  await client.query(
    `UPDATE incidents SET ${setClauses.join(', ')} WHERE id = $1`,
    [incidentId, ...Object.values(updates)],
  );
  await client.query(
    `INSERT INTO incident_journal (tenant_id, incident_id, author_id, entry_type, content)
     VALUES (current_tenant_id(), $1, $2, 'state_change', $3)`,
    [
      incidentId,
      actorUserId,
      `AI auto-applied impact=${suggestion.suggested_impact}, urgency=${suggestion.suggested_urgency}, priority=${priority}`,
    ],
  );
}

/**
 * Run triage for a newly created incident (intended fire-and-forget).
 * Stores a pending suggestion; auto-applies impact/urgency only when tenant flag is set.
 */
export async function runIncidentTriageJob(params: {
  client: PoolClient;
  incidentId: string;
  tenantId: string;
  actorUserId: string;
  title: string;
  description: string | null;
}): Promise<{ suggestionId: string | null; applied: boolean }> {
  const settings = await loadTenantAiSettings(params.client);
  if (!settings.ai_triage_on_create) {
    return { suggestionId: null, applied: false };
  }

  const categories = await loadActiveIncidentCategories(params.client);
  const suggestion = await generateTriageSuggestion(categories, params.title, params.description);
  const suggestionId = await storeTriageSuggestion(params.client, {
    incidentId: params.incidentId,
    tenantId: params.tenantId,
    suggestion,
  });

  let applied = false;
  if (settings.ai_auto_apply_priority) {
    await maybeAutoApplyPriority(params.client, params.incidentId, suggestion, params.actorUserId);
    applied = true;
    await params.client.query(
      `UPDATE incident_ai_suggestions SET status = 'accepted' WHERE id = $1`,
      [suggestionId],
    );
  }

  return { suggestionId, applied };
}
