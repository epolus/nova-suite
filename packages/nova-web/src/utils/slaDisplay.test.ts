/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import { compactDuration, slaClock, SLA_AT_RISK_MS } from './slaDisplay';

const NOW = Date.parse('2026-06-01T12:00:00.000Z');

describe('compactDuration', () => {
  it('formats minutes, hours, and days', () => {
    expect(compactDuration(45 * 60_000)).toBe('45m');
    expect(compactDuration(2 * 3_600_000 + 10 * 60_000)).toBe('2h 10m');
    expect(compactDuration(7 * 3_600_000)).toBe('7h');
    expect(compactDuration(3 * 86_400_000)).toBe('3d');
  });
});

describe('slaClock', () => {
  it('reports remaining time, risk inside the hour, breach, pause, and no clock', () => {
    expect(slaClock({ dueAt: new Date(NOW + 2 * 3_600_000).toISOString(), breached: false }, NOW)).toEqual({
      state: 'on_track',
      remainingMs: 2 * 3_600_000,
    });
    expect(slaClock({ dueAt: new Date(NOW + SLA_AT_RISK_MS).toISOString(), breached: false }, NOW).state).toBe('at_risk');
    expect(slaClock({ dueAt: new Date(NOW - 3_600_000).toISOString(), breached: false }, NOW).state).toBe('breached');
    expect(slaClock({ dueAt: new Date(NOW + 3_600_000).toISOString(), breached: true }, NOW).state).toBe('breached');
    expect(
      slaClock(
        { dueAt: new Date(NOW + 3_600_000).toISOString(), breached: false, pausedAt: new Date(NOW).toISOString() },
        NOW,
      ).state,
    ).toBe('paused');
    expect(slaClock({ dueAt: null, breached: false }, NOW)).toEqual({ state: 'none', remainingMs: null });
  });
});
