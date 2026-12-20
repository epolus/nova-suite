/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import { UNIFIED_BUILDER_DEFAULT_AUTOMATION_CONFIG, validateAutomationConfig } from '@nova-suite/shared';
import {
  afterSuccessStateId,
  insertCiCreateAfterSuccess,
  normalizeAutomationConfig,
  repairEditorAutomation,
  userAskedToCreateCi,
} from './automation-repair';

const FAILED_PROPOSAL =
  "{'kind': 'state_machine', 'schemaVersion': 1, 'startAt': 'activity-1', 'states': [{'id': 'ci-1', 'type': 'action.ci.create', 'result': 'success'}";

describe('automation repair', () => {
  it('detects the CI create request from the failed chat', () => {
    expect(userAskedToCreateCi('can you create a ci after the activity-1 success')).toBe(true);
    expect(afterSuccessStateId('can you create a ci after the activity-1 success', 'start')).toBe('activity-1');
  });

  it('fills missing CI create fields on an otherwise complete graph', () => {
    const normalized = normalizeAutomationConfig({
      kind: 'state_machine',
      schemaVersion: 1,
      startAt: 'create',
      states: [
        {
          id: 'create',
          type: 'action.ci.create',
          url: 'http://nova-engine:4000/api/catalog/automation/ci/create',
          transitions: [{ to: 'done', when: 'success' }, { to: 'failed', when: 'failure' }],
        },
        { id: 'done', type: 'end', result: 'success' },
        { id: 'failed', type: 'end', result: 'failure' },
      ],
    });
    expect(validateAutomationConfig(normalized)).toEqual([]);
    const create = (normalized?.states as Array<Record<string, unknown>>)[0];
    expect(create?.className).toBe('laptop');
    expect(create?.name).toBe('{{request.form_data.asset_tag}}');
  });

  it('inserts a CI create step after activity-1 success', () => {
    const next = insertCiCreateAfterSuccess(UNIFIED_BUILDER_DEFAULT_AUTOMATION_CONFIG, 'activity-1');
    expect(validateAutomationConfig(next)).toEqual([]);
    const states = next?.states as Array<Record<string, unknown>>;
    const activity = states.find((state) => state.id === 'activity-1');
    const create = states.find((state) => state.id === 'ci-1');
    expect(activity?.transitions).toEqual([
      { to: 'ci-1', when: 'success' },
      { to: 'end-failure', when: 'failure' },
    ]);
    expect(create?.type).toBe('action.ci.create');
    expect(create?.url).toBe('http://nova-engine:4000/api/catalog/automation/ci/create');
  });

  it('repairs the truncated Python proposal from the failed chat', () => {
    const repaired = repairEditorAutomation({
      editorJson: JSON.stringify(UNIFIED_BUILDER_DEFAULT_AUTOMATION_CONFIG),
      userMessage: 'can you create a ci after the activity-1 success',
      proposal: FAILED_PROPOSAL,
    });
    expect(validateAutomationConfig(repaired)).toEqual([]);
    const states = repaired?.states as Array<Record<string, unknown>>;
    expect(states.some((state) => state.id === 'activity-1')).toBe(true);
    expect(states.some((state) => state.type === 'action.ci.create')).toBe(true);
  });

  it('does not rewrite the editor for a non-edit question', () => {
    expect(repairEditorAutomation({
      editorJson: JSON.stringify(UNIFIED_BUILDER_DEFAULT_AUTOMATION_CONFIG),
      userMessage: 'what does this workflow do?',
      proposal: FAILED_PROPOSAL,
    })).toBeNull();
  });
});
