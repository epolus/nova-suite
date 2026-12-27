/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import { computeAllowedChangeActions, normalizeStatusAndStage } from './workflow';
import {
  autoActionAfterPhase,
  changeWorkPhase,
  phaseRequiredBeforeAction,
  stampedTaskStatus,
} from './tasks';
import { suggestRiskLevelFromScore } from './risk';
import { canEditChangeClassification, validateScheduleRange } from './mutations';
import { canDecideChangeApproval } from './permissions';

const SCHEDULED = { scheduled_start: '2026-01-01T00:00:00Z', scheduled_end: '2026-01-02T00:00:00Z' };

describe('normalizeStatusAndStage', () => {
  it('maps transition actions to stage/status', () => {
    expect(normalizeStatusAndStage('request_approval')).toEqual({ stage: 'approval', status: 'pending_approval' });
    expect(normalizeStatusAndStage('close')).toEqual({ stage: 'review', status: 'closed' });
    expect(normalizeStatusAndStage('cancel')).toEqual({ stage: 'request', status: 'cancelled' });
    expect(normalizeStatusAndStage('cancel', 'planning')).toEqual({ stage: 'planning', status: 'cancelled' });
    expect(normalizeStatusAndStage('cancel', 'implementation')).toEqual({ stage: 'implementation', status: 'cancelled' });
    expect(normalizeStatusAndStage('nope')).toEqual({ stage: 'request', status: 'draft' });
  });
});

describe('computeAllowedChangeActions', () => {
  it('draft can submit assessment and cancel', () => {
    expect(computeAllowedChangeActions({ status: 'draft' }, 0, false)).toEqual(['submit_assessment', 'cancel']);
  });

  it('assessment needs plan, schedule and service/CI context to request approval', () => {
    const base = { status: 'assessment', implementation_plan: 'plan', ...SCHEDULED };
    expect(computeAllowedChangeActions(base, 0, false)).toEqual(['cancel']);
    expect(computeAllowedChangeActions(base, 0, true)).toEqual(['request_approval', 'cancel']);
    expect(computeAllowedChangeActions({ ...base, service_id: 's1' }, 0, false)).toContain('request_approval');
  });

  it('pending_approval offers approve only when no approvals pending and scheduled', () => {
    const c = { status: 'pending_approval', ...SCHEDULED };
    expect(computeAllowedChangeActions(c, 1, true)).toEqual(['reject', 'cancel']);
    expect(computeAllowedChangeActions(c, 0, true)).toEqual(['reject', 'approve', 'cancel']);
    expect(computeAllowedChangeActions({ status: 'pending_approval' }, 0, true)).toEqual(['reject', 'cancel']);
  });

  it('terminal statuses allow nothing', () => {
    expect(computeAllowedChangeActions({ status: 'closed' }, 0, false)).toEqual([]);
    expect(computeAllowedChangeActions({ status: 'cancelled' }, 0, false)).toEqual([]);
  });
});

describe('suggestRiskLevelFromScore', () => {
  it('uses 8/16/24 thresholds', () => {
    expect(suggestRiskLevelFromScore(7)).toBe('low');
    expect(suggestRiskLevelFromScore(8)).toBe('medium');
    expect(suggestRiskLevelFromScore(16)).toBe('high');
    expect(suggestRiskLevelFromScore(24)).toBe('very_high');
  });
});

describe('change phase tasks', () => {
  it('maps work phases and leaves approval outside the task phases', () => {
    expect(changeWorkPhase('assessment', 'assessment')).toBe('assessment');
    expect(changeWorkPhase('pending_approval', 'approval')).toBeNull();
    expect(changeWorkPhase('approved', 'planning')).toBe('planning');
    expect(changeWorkPhase('scheduled', 'planning')).toBe('planning');
    expect(changeWorkPhase('implementing', 'implementation')).toBe('implementation');
    expect(changeWorkPhase('reviewing', 'review')).toBe('review');
    expect(changeWorkPhase('closed', 'review')).toBeNull();
  });

  it('opens current-phase tasks and cancels phases the change has already passed', () => {
    expect(stampedTaskStatus({ status: 'draft', stage: 'request' }, 'planning')).toBe('pending');
    expect(stampedTaskStatus({ status: 'assessment', stage: 'assessment' }, 'assessment')).toBe('open');
    expect(stampedTaskStatus({ status: 'approved', stage: 'request' }, 'planning')).toBe('open');
    expect(stampedTaskStatus({ status: 'approved', stage: 'request' }, 'assessment')).toBe('cancelled');
    expect(stampedTaskStatus({ status: 'approved', stage: 'request' }, 'implementation')).toBe('pending');
  });

  it('gates leaving a phase and closing while tasks remain open', () => {
    expect(phaseRequiredBeforeAction('request_approval', 'assessment')).toBe('assessment');
    expect(phaseRequiredBeforeAction('start_implementation', 'scheduled')).toBe('planning');
    expect(phaseRequiredBeforeAction('mark_implemented', 'implementing')).toBe('implementation');
    expect(phaseRequiredBeforeAction('start_review', 'implemented')).toBe('implementation');
    expect(phaseRequiredBeforeAction('close', 'reviewing')).toBe('any');
    expect(phaseRequiredBeforeAction('approve', 'pending_approval')).toBeNull();
  });

  it('auto-advances work phases and never approval or PIR close', () => {
    expect(autoActionAfterPhase({ status: 'assessment' })).toBe('request_approval');
    expect(autoActionAfterPhase({ status: 'planning' })).toBeNull();
    expect(autoActionAfterPhase({ status: 'scheduled' })).toBe('start_implementation');
    expect(autoActionAfterPhase({ status: 'implementing' })).toBe('mark_implemented');
    expect(autoActionAfterPhase({ status: 'implemented' })).toBe('start_review');
    expect(autoActionAfterPhase({ status: 'pending_approval' })).toBeNull();
    expect(autoActionAfterPhase({ status: 'reviewing' })).toBeNull();
  });
});

describe('canEditChangeClassification', () => {
  it('allows type and template changes only in draft or assessment', () => {
    expect(canEditChangeClassification('draft')).toBe(true);
    expect(canEditChangeClassification('assessment')).toBe(true);
    expect(canEditChangeClassification('approved')).toBe(false);
    expect(canEditChangeClassification('planning')).toBe(false);
    expect(canEditChangeClassification('pending_approval')).toBe(false);
    expect(canEditChangeClassification('scheduled')).toBe(false);
  });
});

describe('canDecideChangeApproval', () => {
  const fulfiller = { id: 'fulfiller', isAdmin: false };
  const manager = { id: 'manager', isAdmin: false };
  const admin = { id: 'admin', isAdmin: true };

  it('lets only the named approver decide a user approval', () => {
    const approval = { approver_user_id: 'manager', approver_group_id: 'group-1' };
    expect(canDecideChangeApproval(manager, approval, true)).toBe(true);
    expect(canDecideChangeApproval(fulfiller, approval, true)).toBe(false);
    expect(canDecideChangeApproval(admin, approval, false)).toBe(true);
  });

  it('lets approver-group members decide only when no user is named', () => {
    const approval = { approver_user_id: null, approver_group_id: 'group-1' };
    expect(canDecideChangeApproval(fulfiller, approval, true)).toBe(true);
    expect(canDecideChangeApproval(fulfiller, approval, false)).toBe(false);
  });

  it('rejects a fulfiller when the approval has no approver', () => {
    expect(canDecideChangeApproval(fulfiller, { approver_user_id: null, approver_group_id: null }, false)).toBe(false);
  });
});

describe('validateScheduleRange', () => {
  it('rejects end before start with a 400', () => {
    expect(() => validateScheduleRange('2026-01-02T00:00:00Z', '2026-01-01T00:00:00Z')).toThrow(
      /scheduled_end must be greater/,
    );
  });
  it('ignores missing or unparsable values and equal bounds', () => {
    expect(() => validateScheduleRange(null, '2026-01-01T00:00:00Z')).not.toThrow();
    expect(() => validateScheduleRange('garbage', '2026-01-01T00:00:00Z')).not.toThrow();
    expect(() => validateScheduleRange('2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')).not.toThrow();
  });
});
