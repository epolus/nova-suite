/* SPDX-License-Identifier: AGPL-3.0-only */
export type AiPersona = 'ess' | 'agent';

export interface AiConversationContext {
  incidentId?: string;
  catalogTaskId?: string;
  serviceItemId?: string;
}

export type AiEditorKind = 'workflow_editor' | 'catalog_task';

export interface AiEditorSnapshot {
  kind: AiEditorKind;
  json: string;
  workflowType?: string;
  definitionName?: string;
  definitionId?: string;
}

export const AI_EDITOR_JSON_MAX_CHARS = 100_000;

export function capEditorJson(json: string, maxChars = AI_EDITOR_JSON_MAX_CHARS): string {
  return json.length <= maxChars ? json : json.slice(0, maxChars);
}

export interface AiPendingAction {
  id: string;
  action_type: string;
  payload: Record<string, unknown>;
  validation_errors?: string[];
  status?: string;
  expires_at: string;
}

export interface AiChatMessageRow {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  created_at: string;
}

export interface AiStatus {
  enabled: boolean;
  ess_enabled: boolean;
  agent_enabled: boolean;
  provider_configured: boolean;
  default_provider: string;
}
