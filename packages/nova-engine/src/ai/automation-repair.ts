/* SPDX-License-Identifier: AGPL-3.0-only */
import {
  UNIFIED_BUILDER_NODE_DEFAULTS,
  validateAutomationConfig,
} from '@nova-suite/shared';
import { coerceAutomationConfig } from './editor-snapshot';

type AutomationState = Record<string, unknown> & {
  id?: unknown;
  type?: unknown;
  transitions?: unknown;
};

function asConfig(raw: unknown): Record<string, unknown> | null {
  const coerced = coerceAutomationConfig(raw);
  if (!coerced || typeof coerced !== 'object' || Array.isArray(coerced)) return null;
  return coerced as Record<string, unknown>;
}

function asStates(config: Record<string, unknown>): AutomationState[] {
  return Array.isArray(config.states) ? (config.states as AutomationState[]) : [];
}

function uniqueStateId(states: AutomationState[], base: string): string {
  const used = new Set(states.map((state) => String(state.id ?? '')));
  if (!used.has(base)) return base;
  let index = 2;
  while (used.has(`${base}-${index}`)) index += 1;
  return `${base}-${index}`;
}

function findTransitionTarget(state: AutomationState, when: string, fallback: string): string {
  const transitions = Array.isArray(state.transitions) ? state.transitions : [];
  const match = transitions.find((item) => {
    if (!item || typeof item !== 'object') return false;
    return String((item as { when?: unknown }).when ?? '') === when;
  }) as { to?: unknown } | undefined;
  if (typeof match?.to === 'string' && match.to.trim()) return match.to;
  const first = transitions[0] as { to?: unknown } | undefined;
  return typeof first?.to === 'string' && first.to.trim() ? first.to : fallback;
}

function fillCiCreateDefaults(state: AutomationState): AutomationState {
  if (state.type !== 'action.ci.create') return state;
  const defaults = UNIFIED_BUILDER_NODE_DEFAULTS['action.ci.create'];
  return {
    ...state,
    method: typeof state.method === 'string' && state.method ? state.method : (defaults.method ?? 'POST'),
    url: typeof state.url === 'string' && state.url.trim() ? state.url : (defaults.url ?? ''),
    className: typeof state.className === 'string' && state.className.trim()
      ? state.className
      : (defaults.className ?? 'laptop'),
    name: typeof state.name === 'string' && state.name.trim()
      ? state.name
      : (defaults.ciName ?? '{{request.form_data.asset_tag}}'),
  };
}

export function normalizeAutomationConfig(raw: unknown): Record<string, unknown> | null {
  const config = asConfig(raw);
  if (!config) return null;
  const states = asStates(config).map((state) => fillCiCreateDefaults({ ...state }));
  const ids = new Set(states.map((state) => String(state.id ?? '')));
  const successEnd = ids.has('end-success') ? 'end-success' : [...ids][0] ?? 'end-success';
  const failureEnd = ids.has('end-failure') ? 'end-failure' : successEnd;

  const normalizedStates = states.map((state) => {
    if (state.type === 'end') return state;
    const transitions = Array.isArray(state.transitions) ? state.transitions : [];
    if (transitions.length > 0) return state;
    if (state.type === 'delay') {
      return { ...state, transitions: [{ to: successEnd }] };
    }
    return {
      ...state,
      transitions: [
        { to: successEnd, when: 'success' },
        { to: failureEnd, when: 'failure' },
      ],
    };
  });

  return {
    ...config,
    kind: 'state_machine',
    schemaVersion: 1,
    states: normalizedStates,
  };
}

export function looksLikeEditorEditRequest(message: string): boolean {
  return /\b(add|create|insert|change|update|rename|remove|delete|replace|fix|repair)\b/i.test(message);
}

export function userAskedToCreateCi(message: string): boolean {
  return /\b(create|add|insert)\b[\s\S]{0,40}\bci\b/i.test(message)
    || /\baction\.ci\.create\b/i.test(message);
}

export function afterSuccessStateId(message: string, fallback: string): string {
  const match = message.match(/\bafter(?:\s+the)?\s+([A-Za-z0-9._-]+)\s+success/i);
  return match?.[1] ?? fallback;
}

export function configHasCiCreate(config: Record<string, unknown> | null): boolean {
  if (!config) return false;
  return asStates(config).some((state) => state.type === 'action.ci.create');
}

export function insertCiCreateAfterSuccess(
  editorConfig: Record<string, unknown>,
  afterStateId: string,
): Record<string, unknown> | null {
  const states = asStates(editorConfig).map((state) => ({ ...state }));
  const after = states.find((state) => state.id === afterStateId);
  if (!after || after.type === 'end') return null;

  const successTarget = findTransitionTarget(after, 'success', 'end-success');
  const failureTarget = findTransitionTarget(after, 'failure', 'end-failure');
  const ciId = uniqueStateId(states, 'ci-1');
  const defaults = UNIFIED_BUILDER_NODE_DEFAULTS['action.ci.create'];

  after.transitions = [
    { to: ciId, when: 'success' },
    { to: failureTarget, when: 'failure' },
  ];
  states.push({
    id: ciId,
    type: 'action.ci.create',
    method: defaults.method ?? 'POST',
    url: defaults.url ?? 'http://nova-engine:4000/api/catalog/automation/ci/create',
    className: defaults.className ?? 'laptop',
    name: defaults.ciName ?? '{{request.form_data.asset_tag}}',
    displayName: defaults.displayName,
    transitions: [
      { to: successTarget, when: 'success' },
      { to: failureTarget, when: 'failure' },
    ],
  });

  const next = {
    ...editorConfig,
    kind: 'state_machine',
    schemaVersion: 1,
    states,
  };
  return validateAutomationConfig(next).length === 0 ? next : null;
}

export function acceptRecoveredAutomation(
  raw: unknown,
  userMessage: string,
): Record<string, unknown> | null {
  const normalized = normalizeAutomationConfig(raw);
  if (!normalized || validateAutomationConfig(normalized).length > 0) return null;
  if (userAskedToCreateCi(userMessage) && !configHasCiCreate(normalized)) return null;
  return normalized;
}

export function repairEditorAutomation(params: {
  editorJson: string;
  userMessage: string;
  proposal?: unknown;
}): Record<string, unknown> | null {
  const accepted = acceptRecoveredAutomation(params.proposal, params.userMessage);
  if (accepted) return accepted;

  if (!looksLikeEditorEditRequest(params.userMessage) || !userAskedToCreateCi(params.userMessage)) {
    return null;
  }

  const editorConfig = asConfig(params.editorJson);
  if (!editorConfig || validateAutomationConfig(editorConfig).length > 0) return null;
  const startAt = typeof editorConfig.startAt === 'string' ? editorConfig.startAt : '';
  return insertCiCreateAfterSuccess(editorConfig, afterSuccessStateId(params.userMessage, startAt));
}
