/* SPDX-License-Identifier: AGPL-3.0-only */
import { AUTOMATION_STATE_TYPES, validateAutomationConfig } from '@nova-suite/shared';
import { repairEmbeddedToolJson } from './tool-call-parse';

export const AI_EDITOR_JSON_MAX_CHARS = 100_000;

export type AiEditorKind = 'workflow_editor' | 'catalog_task';

export interface AiEditorSnapshot {
  kind: AiEditorKind;
  json: string;
  workflowType?: string;
  definitionName?: string;
  definitionId?: string;
  truncated?: boolean;
}

export function capEditorJson(json: string, maxChars = AI_EDITOR_JSON_MAX_CHARS): { json: string; truncated: boolean } {
  if (json.length <= maxChars) return { json, truncated: false };
  return { json: json.slice(0, maxChars), truncated: true };
}

function boundedScanLength(text: string): number {
  return Math.min(text.length, AI_EDITOR_JSON_MAX_CHARS);
}

function convertPythonLiterals(text: string): string {
  let out = '';
  let inSingle = false;
  let inDouble = false;
  let escape = false;
  const limit = boundedScanLength(text);
  for (let i = 0; i < AI_EDITOR_JSON_MAX_CHARS; i++) {
    if (i >= limit) break;
    const ch = text[i] ?? '';
    if (escape) {
      out += ch;
      escape = false;
      continue;
    }
    if (ch === '\\') {
      out += ch;
      escape = true;
      continue;
    }
    if (!inDouble && ch === "'") {
      inSingle = !inSingle;
      out += '"';
      continue;
    }
    if (!inSingle && ch === '"') {
      inDouble = !inDouble;
      out += ch;
      continue;
    }
    if (inSingle && ch === '"') {
      out += '\\"';
      continue;
    }
    out += ch;
  }
  return out
    .replace(/\bTrue\b/g, 'true')
    .replace(/\bFalse\b/g, 'false')
    .replace(/\bNone\b/g, 'null');
}

function closeTruncatedJson(text: string): string {
  const stack: string[] = [];
  let inSingle = false;
  let inDouble = false;
  let escape = false;
  const limit = boundedScanLength(text);
  for (let i = 0; i < AI_EDITOR_JSON_MAX_CHARS; i++) {
    if (i >= limit) break;
    const ch = text[i] ?? '';
    if (escape) {
      escape = false;
      continue;
    }
    if (ch === '\\') {
      escape = true;
      continue;
    }
    if (!inDouble && ch === "'") {
      inSingle = !inSingle;
      continue;
    }
    if (!inSingle && ch === '"') {
      inDouble = !inDouble;
      continue;
    }
    if (inSingle || inDouble) continue;
    if (ch === '{' || ch === '[') stack.push(ch);
    else if (ch === '}' && stack[stack.length - 1] === '{') stack.pop();
    else if (ch === ']' && stack[stack.length - 1] === '[') stack.pop();
  }
  let closed = text;
  if (inSingle) closed += "'";
  if (inDouble) closed += '"';
  while (stack.length > 0) {
    closed += stack.pop() === '{' ? '}' : ']';
  }
  return closed;
}

export function parseLooseJson(text: string): unknown {
  const source = capEditorJson(text).json;
  const candidates = [
    source,
    repairEmbeddedToolJson(source),
    convertPythonLiterals(repairEmbeddedToolJson(source)),
    closeTruncatedJson(convertPythonLiterals(repairEmbeddedToolJson(source))),
  ];
  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate) as unknown;
    } catch {
      // try the next repair
    }
  }
  return text;
}

export function coerceAutomationConfig(raw: unknown): unknown {
  let value = raw;
  if (typeof value === 'string') {
    value = parseLooseJson(value);
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  const config = { ...(value as Record<string, unknown>) };
  if (typeof config.states === 'string') {
    const parsedStates = parseLooseJson(config.states);
    if (Array.isArray(parsedStates)) config.states = parsedStates;
  }
  return config;
}

function extractBalancedJsonObject(text: string, openBraceIndex: number): string | null {
  let depth = 0;
  const limit = boundedScanLength(text);
  for (let i = openBraceIndex; i < AI_EDITOR_JSON_MAX_CHARS; i++) {
    if (i >= limit) break;
    const ch = text[i];
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return text.slice(openBraceIndex, i + 1);
    }
  }
  return null;
}

function forEachJsonObjectCandidate(text: string, visit: (candidate: string) => void): void {
  const limit = boundedScanLength(text);
  for (let i = 0; i < AI_EDITOR_JSON_MAX_CHARS; i++) {
    if (i >= limit) break;
    if (text[i] !== '{') continue;
    visit(extractBalancedJsonObject(text, i) ?? text.slice(i, limit));
  }
}

function asStateMachine(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const config = value as Record<string, unknown>;
  return config.kind === 'state_machine' ? config : null;
}

export function extractStateMachineFromText(text: string): Record<string, unknown> | null {
  let found: Record<string, unknown> | null = null;
  forEachJsonObjectCandidate(text, (candidate) => {
    const parsed = asStateMachine(coerceAutomationConfig(candidate));
    if (parsed) found = parsed;
  });
  if (!found) {
    found = asStateMachine(coerceAutomationConfig(text));
  }
  return found;
}

export function extractValidStateMachineFromText(text: string): Record<string, unknown> | null {
  let found: Record<string, unknown> | null = null;
  forEachJsonObjectCandidate(text, (candidate) => {
    const parsed = asStateMachine(coerceAutomationConfig(candidate));
    if (parsed && validateAutomationConfig(parsed).length === 0) found = parsed;
  });
  if (!found) {
    const parsed = asStateMachine(coerceAutomationConfig(text));
    if (parsed && validateAutomationConfig(parsed).length === 0) found = parsed;
  }
  return found;
}

export function extractValidStateMachineFromTexts(texts: string[]): Record<string, unknown> | null {
  for (let i = texts.length - 1; i >= 0; i -= 1) {
    const found = extractValidStateMachineFromText(texts[i] ?? '');
    if (found) return found;
  }
  return null;
}

export function extractStateMachineFromTexts(texts: string[]): Record<string, unknown> | null {
  for (let i = texts.length - 1; i >= 0; i -= 1) {
    const found = extractStateMachineFromText(texts[i] ?? '');
    if (found) return found;
  }
  return null;
}

export function editorJsonLooksValid(json: string): boolean {
  try {
    const parsed = JSON.parse(json) as unknown;
    return Boolean(parsed && typeof parsed === 'object' && !Array.isArray(parsed));
  } catch {
    return false;
  }
}

export function formatEditorSnapshotForPrompt(editor: AiEditorSnapshot): string {
  const lines = [
    `Editor: ${editor.kind}`,
    editor.definitionName ? `Definition name: ${editor.definitionName}` : '',
    editor.workflowType ? `Workflow type: ${editor.workflowType}` : '',
    editor.definitionId ? `Definition id: ${editor.definitionId}` : '',
    editor.truncated ? 'Note: the JSON below was truncated because it exceeded the size limit.' : '',
    'The user is editing this automation JSON in the open editor.',
    'Propose a full replacement state_machine via propose_automation_config.',
    'Pass automation_config as a JSON object, not a string.',
    'Preserve unchanged states. Use only these state types: ' + AUTOMATION_STATE_TYPES.join(', ') + '.',
    'kind must be "state_machine" and schemaVersion must be 1.',
    'Example delay state: {"id":"delay-1","type":"delay","delaySeconds":5,"transitions":[{"to":"end-success"}]}.',
    'Example CI create state: {"id":"ci-1","type":"action.ci.create","method":"POST","url":"http://nova-engine:4000/api/catalog/automation/ci/create","className":"laptop","name":"{{request.form_data.asset_tag}}","transitions":[{"to":"end-success","when":"success"},{"to":"end-failure","when":"failure"}]}.',
    'When inserting a step after another state succeeds, rewire that state success transition to the new step and keep every existing state.',
    'action.ci.create requires url, className, name, and success/failure transitions.',
    editorJsonLooksValid(editor.json)
      ? ''
      : 'The current editor text is not valid JSON. Repair it if the user asks, otherwise keep as much structure as possible.',
    'Current editor JSON:',
    editor.json,
  ];
  return lines.filter(Boolean).join('\n');
}
