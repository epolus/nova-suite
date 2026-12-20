/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import { lastValidAutomationConfig, validAutomationConfigFromAction } from './automationApply';
import type { AiPendingAction } from '../../api/types';

const validAction = (id: string, startAt: string): AiPendingAction => ({
  id,
  action_type: 'propose_automation_config',
  payload: {
    automation_config: {
      kind: 'state_machine',
      schemaVersion: 1,
      startAt,
      states: [{ id: startAt, type: 'end', result: 'success' }],
    },
  },
  expires_at: '2099-01-01T00:00:00.000Z',
});

describe('automation apply helpers', () => {
  it('rejects invalid or non-automation actions', () => {
    expect(validAutomationConfigFromAction({
      id: '1',
      action_type: 'propose_work_note',
      payload: {},
      expires_at: '2099-01-01T00:00:00.000Z',
    })).toBeNull();
    expect(validAutomationConfigFromAction({
      ...validAction('2', 'done'),
      validation_errors: ['automation_config.startAt is required'],
    })).toBeNull();
  });

  it('returns the last valid proposed config', () => {
    const config = lastValidAutomationConfig([
      validAction('1', 'first'),
      {
        ...validAction('2', 'bad'),
        validation_errors: ['invalid'],
      },
      validAction('3', 'latest'),
    ]);
    expect(config?.startAt).toBe('latest');
  });
});
