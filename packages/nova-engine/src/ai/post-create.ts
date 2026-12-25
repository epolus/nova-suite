/* SPDX-License-Identifier: AGPL-3.0-only */
import { db } from '../data/db';
import { evaluateEssDeflection } from './ess-deflection';
import {
  generateTriageSuggestion,
  loadActiveIncidentCategories,
  maybeAutoApplyPriority,
  runIncidentTriageJob,
  storeTriageSuggestion,
} from './triage';
import { loadTenantAiSettings } from './tenant-ai-settings';

const SYSTEM_ACTOR = '00000000-0000-0000-0000-000000000000';

/**
 * Fire-and-forget AI assist after incident create:
 * triage suggestions (+ optional priority auto-apply) and ESS KB deflection.
 */
export function schedulePostCreateAiAssist(params: {
  tenantId: string;
  actorUserId: string;
  incidentId: string;
  title: string;
  description: string | null;
  /** When true, also evaluate ESS knowledge deflection. */
  essChannel?: boolean;
}): void {
  const actor = params.actorUserId || SYSTEM_ACTOR;
  void (async () => {
    const prepared = await db.withTenantContext(params.tenantId, actor, 'admin', async (client) => {
      const settings = await loadTenantAiSettings(client);
      const categories = settings.ai_triage_on_create
        ? await loadActiveIncidentCategories(client)
        : [];
      return { settings, categories };
    });

    if (prepared.settings.ai_triage_on_create) {
      const suggestion = await generateTriageSuggestion(
        prepared.categories,
        params.title,
        params.description,
      );
      await db.withTenantContext(params.tenantId, actor, 'admin', async (client) => {
        const suggestionId = await storeTriageSuggestion(client, {
          incidentId: params.incidentId,
          tenantId: params.tenantId,
          suggestion,
        });
        if (prepared.settings.ai_auto_apply_priority) {
          await maybeAutoApplyPriority(client, params.incidentId, suggestion, actor);
          await client.query(
            `UPDATE incident_ai_suggestions SET status = 'accepted' WHERE id = $1`,
            [suggestionId],
          );
        }
      });
    }

    if (params.essChannel) {
      await db.withTenantContext(params.tenantId, actor, 'admin', async (client) => {
        await evaluateEssDeflection(client, {
          incidentId: params.incidentId,
          title: params.title,
          description: params.description,
          actorUserId: actor,
        });
      });
    }
  })().catch(() => {
    /* best-effort; create path must not fail on AI */
  });
}

export { runIncidentTriageJob };
