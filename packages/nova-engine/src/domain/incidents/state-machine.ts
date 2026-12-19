/* SPDX-License-Identifier: AGPL-3.0-only */

export const INCIDENT_STATUSES = [
  'new',
  'assigned',
  'in_progress',
  'pending',
  'resolved',
  'closed',
  'cancelled',
] as const;

export type IncidentStatus = (typeof INCIDENT_STATUSES)[number];

const TRANSITIONS: Record<IncidentStatus, readonly IncidentStatus[]> = {
  new: ['assigned', 'in_progress', 'pending', 'resolved', 'cancelled'],
  assigned: ['new', 'in_progress', 'pending', 'resolved', 'cancelled'],
  in_progress: ['assigned', 'pending', 'resolved', 'cancelled'],
  pending: ['assigned', 'in_progress', 'resolved', 'cancelled'],
  resolved: ['in_progress', 'closed'],
  closed: [],
  cancelled: [],
};

export function isIncidentStatus(value: unknown): value is IncidentStatus {
  return typeof value === 'string' && (INCIDENT_STATUSES as readonly string[]).includes(value);
}

export function isTerminalIncidentStatus(status: string): boolean {
  return status === 'closed' || status === 'cancelled';
}

export function canTransitionIncident(
  from: string,
  to: string,
  opts: { adminCorrection?: boolean } = {},
): boolean {
  if (!isIncidentStatus(from) || !isIncidentStatus(to)) return false;
  if (from === to) return true;
  if (opts.adminCorrection && isTerminalIncidentStatus(from) && to === 'in_progress') {
    return true;
  }
  return TRANSITIONS[from].includes(to);
}

export function assertIncidentTransition(
  from: string,
  to: string,
  opts: { adminCorrection?: boolean } = {},
): string | null {
  if (canTransitionIncident(from, to, opts)) return null;
  if (to === 'closed' && from !== 'resolved') {
    return 'Incidents can only be closed from resolved';
  }
  return `Cannot change incident status from ${from} to ${to}`;
}
