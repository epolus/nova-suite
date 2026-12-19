/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import { buildRequestTaskQueueFilters } from './task-queue';

describe('buildRequestTaskQueueFilters', () => {
  it('defaults to pending and in-progress tasks', () => {
    const f = buildRequestTaskQueueFilters({}, 'user-1');
    expect(f.conditions).toEqual([`rt.status IN ('pending', 'in_progress')`]);
  });

  it('matches manager approvals against requested_for when present', () => {
    const f = buildRequestTaskQueueFilters({ assigned_to_me: 'true' }, 'user-1');
    expect(f.conditions.some((c) => c.includes('COALESCE(r.requested_for, r.requester_id)'))).toBe(true);
    expect(f.params).toEqual(['user-1', 'user-1']);
  });

  it('does not require group membership when only assigned_to_me is set', () => {
    const f = buildRequestTaskQueueFilters({ assigned_to_me: 'true' }, 'user-1');
    expect(f.conditions.join(' ')).not.toMatch(/assigned_group_id IN \(SELECT group_id FROM assignment_group_members WHERE user_id = \$3\)/);
    expect(f.conditions.filter((c) => c.includes('assignment_group_members')).length).toBe(1);
  });

  it('can hide approval tasks from the fulfillment queue', () => {
    const f = buildRequestTaskQueueFilters({ assigned_to_me: 'true', exclude_approvals: 'true' }, 'user-1');
    expect(f.conditions).toContain(`rt.task_type <> 'approval'`);
  });

  it('restricts my_groups to the caller assignment groups', () => {
    const f = buildRequestTaskQueueFilters({ my_groups: 'true' }, 'user-1');
    expect(f.conditions.some((c) => c.includes('rt.assigned_group_id IN'))).toBe(true);
    expect(f.params).toEqual(['user-1']);
  });
});
