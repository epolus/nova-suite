/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import { collectTurnRecoveryTexts, RECENT_CHAT_HISTORY_SQL } from './orchestrator';

describe('recent chat history query', () => {
  it('loads the latest 40 user and assistant messages in chronological order', () => {
    expect(RECENT_CHAT_HISTORY_SQL).toContain("role IN ('user', 'assistant')");
    expect(RECENT_CHAT_HISTORY_SQL).toContain('ORDER BY created_at DESC');
    expect(RECENT_CHAT_HISTORY_SQL).toContain('LIMIT 40');
    expect(RECENT_CHAT_HISTORY_SQL).toMatch(/recent\s+ORDER BY created_at ASC/);
  });

  it('collects assistant, tool, and tool-call text from the current turn only', () => {
    const texts = collectTurnRecoveryTexts(
      [
        { role: 'system', content: '{"kind":"state_machine"}' },
        { role: 'user', content: 'old question' },
        { role: 'assistant', content: 'old reply' },
        { role: 'user', content: 'add a delay' },
        {
          role: 'assistant',
          content: '',
          tool_calls: [{
            id: 't1',
            name: 'propose_automation_config',
            arguments: { automation_config: '{"kind":"state_machine"}' },
          }],
        },
        { role: 'tool', content: '{"validation_errors":["bad"]}' },
      ],
      'final summary',
    );
    expect(texts).toEqual([
      '{"automation_config":"{\\"kind\\":\\"state_machine\\"}"}',
      '{"kind":"state_machine"}',
      '{"validation_errors":["bad"]}',
      'final summary',
    ]);
  });
});
