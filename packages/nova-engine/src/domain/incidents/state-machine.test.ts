/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import { assertIncidentTransition, canTransitionIncident } from './state-machine';

describe('incident state machine', () => {
  it('allows the service-desk happy path', () => {
    expect(canTransitionIncident('new', 'assigned')).toBe(true);
    expect(canTransitionIncident('assigned', 'in_progress')).toBe(true);
    expect(canTransitionIncident('in_progress', 'pending')).toBe(true);
    expect(canTransitionIncident('pending', 'in_progress')).toBe(true);
    expect(canTransitionIncident('in_progress', 'resolved')).toBe(true);
    expect(canTransitionIncident('resolved', 'closed')).toBe(true);
  });

  it('rejects closing an open ticket and jumping from closed', () => {
    expect(assertIncidentTransition('in_progress', 'closed')).toMatch(/resolved/);
    expect(canTransitionIncident('closed', 'in_progress')).toBe(false);
    expect(canTransitionIncident('closed', 'in_progress', { adminCorrection: true })).toBe(true);
    expect(canTransitionIncident('new', 'closed')).toBe(false);
  });

  it('allows reopen from resolved to in progress', () => {
    expect(canTransitionIncident('resolved', 'in_progress')).toBe(true);
    expect(canTransitionIncident('resolved', 'assigned')).toBe(false);
  });
});
