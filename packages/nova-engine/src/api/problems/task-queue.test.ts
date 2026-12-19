/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import { buildProblemTaskQueueFilters } from './task-queue';

describe('buildProblemTaskQueueFilters', () => {
  it('defaults to open problem tasks', () => {
    const f = buildProblemTaskQueueFilters({}, 'user-1');
    expect(f.conditions).toContain(`t.status IN ('pending', 'in_progress', 'blocked')`);
  });

  it('scopes assigned_to_me including unassigned group work', () => {
    const f = buildProblemTaskQueueFilters({ assigned_to_me: 'true' }, 'user-1');
    expect(f.conditions.some((c) => c.includes('t.assigned_to = $1'))).toBe(true);
    expect(f.params).toEqual(['user-1']);
  });

  it('scopes my_groups to the task or parent problem group', () => {
    const f = buildProblemTaskQueueFilters({ my_groups: 'true' }, 'user-1');
    expect(f.conditions.some((c) => c.includes('COALESCE(t.assignment_group_id, p.assignment_group_id)'))).toBe(true);
    expect(f.params).toEqual(['user-1']);
  });
});
