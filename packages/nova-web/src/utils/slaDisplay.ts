/* SPDX-License-Identifier: AGPL-3.0-only */

/**
 * Wall-clock window that matches the incident list SQL filter
 * (`now() + interval '1 hour'` in packages/nova-engine/src/api/incidents/list.ts).
 * sla_due_at is already the business-hours deadline, so remaining time is
 * the clock time until that instant.
 */
export const SLA_AT_RISK_MS = 60 * 60 * 1000;

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export type SlaClockState = 'breached' | 'at_risk' | 'on_track' | 'paused' | 'none';

export interface SlaClockInput {
  dueAt: string | null;
  breached: boolean;
  pausedAt?: string | null;
}

export interface SlaClock {
  state: SlaClockState;
  /** Negative when the deadline is already past. Null when there is no clock. */
  remainingMs: number | null;
}

/** A span as short as a table cell wants it: "45m", "2h 10m", "7h", "3d". */
export function compactDuration(ms: number): string {
  const span = Math.max(Math.abs(ms), MINUTE_MS);
  if (span >= 2 * DAY_MS) return `${Math.floor(span / DAY_MS)}d`;
  if (span >= HOUR_MS) {
    const hours = Math.floor(span / HOUR_MS);
    const minutes = Math.floor((span % HOUR_MS) / MINUTE_MS);
    return hours < 10 && minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  }
  return `${Math.floor(span / MINUTE_MS)}m`;
}

export function slaClock(input: SlaClockInput, now = Date.now()): SlaClock {
  if (input.pausedAt && !input.breached) {
    return { state: 'paused', remainingMs: input.dueAt ? Date.parse(input.dueAt) - now : null };
  }
  if (!input.dueAt && !input.breached) return { state: 'none', remainingMs: null };

  const remainingMs = input.dueAt ? Date.parse(input.dueAt) - now : null;
  if (input.breached || (remainingMs != null && remainingMs <= 0)) {
    return { state: 'breached', remainingMs };
  }
  if (remainingMs != null && remainingMs <= SLA_AT_RISK_MS) {
    return { state: 'at_risk', remainingMs };
  }
  return { state: 'on_track', remainingMs };
}
