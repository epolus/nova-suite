/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import {
  allowedProblemActions,
  nextStatusForAction,
  resolutionCodeForAction,
} from './problem-lifecycle';
import { problemPriorityFromMatrix } from './problem-priority';

describe('problem lifecycle', () => {
  it('starts with confirm, cancel, and duplicate', () => {
    expect(allowedProblemActions('new')).toEqual(['confirm', 'cancel', 'duplicate']);
  });

  it('moves a confirmed problem through RCA, fix, resolve, and complete', () => {
    expect(nextStatusForAction('confirm')).toBe('investigating');
    expect(nextStatusForAction('identify_root_cause')).toBe('root_cause_identified');
    expect(nextStatusForAction('start_fix')).toBe('fix_in_progress');
    expect(nextStatusForAction('resolve')).toBe('resolved');
    expect(nextStatusForAction('complete')).toBe('closed');
    expect(resolutionCodeForAction('resolve')).toBe('fix_applied');
  });

  it('reopens resolved, closed, and cancelled problems', () => {
    expect(allowedProblemActions('closed')).toContain('reanalyze');
    expect(nextStatusForAction('reanalyze')).toBe('investigating');
    expect(allowedProblemActions('cancelled')).toEqual(['reanalyze']);
  });
});

describe('problem priority matrix', () => {
  it('maps matrix scores onto problem labels', () => {
    expect(problemPriorityFromMatrix(1)).toBe('critical');
    expect(problemPriorityFromMatrix(2)).toBe('high');
    expect(problemPriorityFromMatrix(3)).toBe('medium');
    expect(problemPriorityFromMatrix(5)).toBe('low');
  });
});
