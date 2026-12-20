/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import {
  capEditorJson,
  coerceAutomationConfig,
  editorJsonLooksValid,
  extractValidStateMachineFromText,
  extractValidStateMachineFromTexts,
  formatEditorSnapshotForPrompt,
} from './editor-snapshot';

describe('editor snapshot helpers', () => {
  it('leaves short JSON unchanged', () => {
    expect(capEditorJson('{"kind":"state_machine"}', 100)).toEqual({
      json: '{"kind":"state_machine"}',
      truncated: false,
    });
  });

  it('truncates JSON that exceeds the cap', () => {
    const capped = capEditorJson('abcdefghij', 4);
    expect(capped).toEqual({ json: 'abcd', truncated: true });
  });

  it('parses stringified automation_config objects', () => {
    expect(coerceAutomationConfig('{"kind":"state_machine"}')).toEqual({ kind: 'state_machine' });
    expect(coerceAutomationConfig('{')).toEqual({});
  });

  it('parses Python-style and truncated automation JSON', () => {
    expect(coerceAutomationConfig("{'kind': 'state_machine', 'schemaVersion': 1}")).toEqual({
      kind: 'state_machine',
      schemaVersion: 1,
    });
    expect(
      coerceAutomationConfig(
        "{'kind': 'state_machine', 'schemaVersion': 1, 'startAt': 'activity-1', 'states': [{'id': 'ci-1', 'type': 'action.ci.create', 'result': 'success'}",
      ),
    ).toEqual({
      kind: 'state_machine',
      schemaVersion: 1,
      startAt: 'activity-1',
      states: [{ id: 'ci-1', type: 'action.ci.create', result: 'success' }],
    });
  });

  it('detects invalid editor text', () => {
    expect(editorJsonLooksValid('{')).toBe(false);
    expect(editorJsonLooksValid('[]')).toBe(false);
    expect(editorJsonLooksValid('{"kind":"state_machine"}')).toBe(true);
  });

  it('includes current JSON and repair guidance in the prompt block', () => {
    const block = formatEditorSnapshotForPrompt({
      kind: 'workflow_editor',
      json: '{',
      definitionName: 'Ticket triage',
      workflowType: 'ticket-triage-workflow',
    });
    expect(block).toContain('Editor: workflow_editor');
    expect(block).toContain('Ticket triage');
    expect(block).toContain('not valid JSON');
    expect(block).toContain('Current editor JSON:\n{');
    expect(block).toContain('propose_automation_config');
    expect(block).toContain('action.ci.create');
  });

  it('extracts a valid state_machine from assistant text', () => {
    const text = 'Here is the workflow: {"kind":"state_machine","schemaVersion":1,"startAt":"done","states":[{"id":"done","type":"end","result":"success"}]} thanks';
    expect(extractValidStateMachineFromText(text)?.startAt).toBe('done');
    expect(extractValidStateMachineFromText('no json here')).toBeNull();
  });

  it('prefers the last valid state_machine in a reply', () => {
    const text = [
      '{"kind":"state_machine","schemaVersion":1,"startAt":"first","states":[{"id":"first","type":"end","result":"success"}]}',
      '{"kind":"state_machine","schemaVersion":1,"startAt":"second","states":[{"id":"second","type":"end","result":"success"}]}',
    ].join(' then ');
    expect(extractValidStateMachineFromText(text)?.startAt).toBe('second');
    expect(extractValidStateMachineFromTexts(['nope', text])?.startAt).toBe('second');
  });
});
