/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import { buildChangeTaskQueueFilters } from './tasks';

describe('buildChangeTaskQueueFilters', () => {
  it('defaults to open and in-progress tasks', () => {
    const f = buildChangeTaskQueueFilters({}, 'user-1');
    expect(f.conditions).toContain(`t.status IN ('open', 'in_progress')`);
  });

  it('includes unassigned group work and unassigned tasks on changes assigned to me', () => {
    const f = buildChangeTaskQueueFilters({ assigned_to_me: 'true' }, 'user-1');
    expect(f.conditions.some((c) => c.includes('t.assigned_to = $1'))).toBe(true);
    expect(f.conditions.some((c) => c.includes('c.assigned_to = $1'))).toBe(true);
    expect(f.params).toEqual(['user-1']);
  });

  it('scopes my_groups to the task or parent change group', () => {
    const f = buildChangeTaskQueueFilters({ my_groups: 'true' }, 'user-1');
    expect(f.conditions.some((c) => c.includes('COALESCE(t.assignment_group_id, c.assignment_group_id)'))).toBe(true);
  });
});
