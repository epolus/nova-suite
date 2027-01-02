/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import { warningReached } from './request-sla';

describe('warningReached', () => {
  it('flags the warning point before the due time', () => {
    const started = new Date('2026-01-01T00:00:00.000Z');
    const due = new Date('2026-01-01T10:00:00.000Z');
    const warningAt = new Date('2026-01-01T08:00:00.000Z');
    expect(warningReached(due, started, 80, warningAt)).toBe(true);
    expect(warningReached(due, started, 80, new Date('2026-01-01T07:59:00.000Z'))).toBe(false);
  });
});
