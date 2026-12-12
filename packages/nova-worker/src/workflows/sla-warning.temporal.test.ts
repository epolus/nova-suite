/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import { warningAtMs } from './sla-warning';

describe('sla warning workflow timing', () => {
  it('loads the Temporal testing package for workflow tests', async () => {
    const testing = await import('@temporalio/testing');
    expect(typeof testing.TestWorkflowEnvironment.createTimeSkipping).toBe('function');
  });

  it('schedules the warning before the SLA due time', () => {
    const startedAt = Date.parse('2026-03-10T10:00:00.000Z');
    const dueMs = Date.parse('2026-03-10T11:00:00.000Z');
    expect(warningAtMs(dueMs, dueMs - startedAt, startedAt, 80)).toBeLessThan(dueMs);
  });
});
