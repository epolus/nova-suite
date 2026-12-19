/* SPDX-License-Identifier: AGPL-3.0-only */

export const PROBLEM_STATUSES = [
  'new',
  'investigating',
  'root_cause_identified',
  'fix_in_progress',
  'known_error',
  'resolved',
  'closed',
  'cancelled',
] as const;

export type ProblemStatus = (typeof PROBLEM_STATUSES)[number];

export const PROBLEM_RESOLUTION_CODES = [
  'fix_applied',
  'risk_accepted',
  'duplicate',
  'canceled',
] as const;

export type ProblemResolutionCode = (typeof PROBLEM_RESOLUTION_CODES)[number];

export const PROBLEM_LIFECYCLE_ACTIONS = [
  'confirm',
  'identify_root_cause',
  'mark_known_error',
  'start_fix',
  'resolve',
  'complete',
  'cancel',
  'accept_risk',
  'duplicate',
  'reanalyze',
  'resolve_related_incidents',
] as const;

export type ProblemLifecycleAction = (typeof PROBLEM_LIFECYCLE_ACTIONS)[number];

const ACTION_FROM: Record<ProblemLifecycleAction, readonly ProblemStatus[]> = {
  confirm: ['new'],
  identify_root_cause: ['investigating'],
  mark_known_error: ['investigating', 'root_cause_identified'],
  start_fix: ['root_cause_identified', 'known_error'],
  resolve: ['fix_in_progress'],
  complete: ['resolved'],
  cancel: ['new', 'investigating'],
  accept_risk: ['investigating', 'root_cause_identified', 'known_error'],
  duplicate: ['new', 'investigating'],
  reanalyze: ['resolved', 'closed', 'cancelled'],
  resolve_related_incidents: ['resolved', 'closed'],
};

const ACTION_TO: Record<Exclude<ProblemLifecycleAction, 'resolve_related_incidents'>, ProblemStatus> = {
  confirm: 'investigating',
  identify_root_cause: 'root_cause_identified',
  mark_known_error: 'known_error',
  start_fix: 'fix_in_progress',
  resolve: 'resolved',
  complete: 'closed',
  cancel: 'cancelled',
  accept_risk: 'closed',
  duplicate: 'closed',
  reanalyze: 'investigating',
};

export function isProblemLifecycleAction(value: unknown): value is ProblemLifecycleAction {
  return typeof value === 'string' && (PROBLEM_LIFECYCLE_ACTIONS as readonly string[]).includes(value);
}

export function allowedProblemActions(status: string): ProblemLifecycleAction[] {
  return PROBLEM_LIFECYCLE_ACTIONS.filter((action) =>
    (ACTION_FROM[action] as readonly string[]).includes(status),
  );
}

export function nextStatusForAction(action: ProblemLifecycleAction): ProblemStatus | null {
  if (action === 'resolve_related_incidents') return null;
  return ACTION_TO[action];
}

export function assertProblemActionAllowed(status: string, action: ProblemLifecycleAction): void {
  if (!(ACTION_FROM[action] as readonly string[]).includes(status)) {
    throw new Error(`Action ${action} is not allowed from status ${status}`);
  }
}

export function resolutionCodeForAction(action: ProblemLifecycleAction): ProblemResolutionCode | null {
  if (action === 'resolve' || action === 'complete') return 'fix_applied';
  if (action === 'accept_risk') return 'risk_accepted';
  if (action === 'duplicate') return 'duplicate';
  if (action === 'cancel') return 'canceled';
  return null;
}
