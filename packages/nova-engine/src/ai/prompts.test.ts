/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import { buildSystemPrompt } from './prompts';

describe('buildSystemPrompt', () => {
  it('includes the live editor JSON for agent turns', () => {
    const prompt = buildSystemPrompt('agent', undefined, {
      kind: 'workflow_editor',
      json: '{"kind":"state_machine","schemaVersion":1,"startAt":"done","states":[]}',
      definitionName: 'Onboarding',
    });
    expect(prompt).toContain('Onboarding');
    expect(prompt).toContain('Current editor JSON:');
    expect(prompt).toContain('"startAt":"done"');
    expect(prompt).toContain('editor draft was updated');
    expect(prompt).toContain('Do not call incident tools');
    expect(prompt).toContain('action.ci.create');
    expect(prompt).toContain('JSON object');
  });

  it('tells ESS to cite in-app knowledge article paths', () => {
    const prompt = buildSystemPrompt('ess');
    expect(prompt).toContain('/knowledge?articleId=<id>');
    expect(prompt).toContain('Do not wrap that path in markdown');
  });

  it('does not add editor instructions for ESS', () => {
    const prompt = buildSystemPrompt('ess', undefined, {
      kind: 'workflow_editor',
      json: '{"kind":"state_machine"}',
    });
    expect(prompt).not.toContain('Current editor JSON:');
  });
});
