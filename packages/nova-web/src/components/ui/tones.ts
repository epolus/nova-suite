/* SPDX-License-Identifier: AGPL-3.0-only */

/** Status colour comes from one map. Call sites pick a tone, not a hex. */
export const TONE_CLASSES = {
  neutral: 'border-border bg-muted text-muted-foreground',
  info: 'border-sky-500/25 bg-sky-500/10 text-sky-700 dark:text-sky-300',
  success: 'border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  warning: 'border-amber-500/25 bg-amber-500/10 text-amber-800 dark:text-amber-300',
  danger: 'border-red-500/25 bg-red-500/10 text-red-700 dark:text-red-300',
  purple: 'border-purple-500/25 bg-purple-500/10 text-purple-700 dark:text-purple-300',
  indigo: 'border-indigo-500/25 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300',
} as const;

export type Tone = keyof typeof TONE_CLASSES;

const VALUE_TONES: Record<string, Tone> = {
  new: 'info',
  submitted: 'info',
  pending_approval: 'warning',
  approved: 'success',
  rejected: 'danger',
  assigned: 'purple',
  in_progress: 'indigo',
  registered: 'info',
  comment: 'info',
  work_note: 'warning',
  state_change: 'neutral',
  done: 'success',
  pending: 'warning',
  resolved: 'success',
  fulfilled: 'success',
  closed: 'neutral',
  cancelled: 'neutral',
  skipped: 'neutral',
  completed: 'success',
  failed: 'warning',
  ignored: 'neutral',
  created: 'success',
  updated: 'info',
  skipped_closed: 'warning',
  error: 'danger',
  major_incident_manager: 'warning',
  event_operator: 'danger',
  event_manager: 'danger',
  pending_acceptance: 'warning',
  declared: 'warning',
  investigating: 'indigo',
  monitoring: 'warning',
  critical: 'danger',
  firing: 'danger',
  incident: 'indigo',
  workflow: 'info',
  none: 'neutral',
  high: 'warning',
  medium: 'warning',
  low: 'success',
  draft: 'neutral',
  review: 'warning',
  published: 'success',
  active: 'success',
  installed: 'success',
  ordered: 'indigo',
  received: 'info',
  in_stock: 'info',
  in_use: 'success',
  maintenance: 'warning',
  retired: 'neutral',
  disposed: 'neutral',
  planned: 'info',
  production: 'danger',
  staging: 'warning',
  development: 'info',
  test: 'neutral',
  depends_on: 'danger',
  used_by: 'info',
  runs_on: 'purple',
  connected_to: 'info',
  part_of: 'warning',
  manages: 'success',
};

export function toneForValue(value: string): Tone {
  return VALUE_TONES[value] ?? 'neutral';
}

export function toneClass(tone: Tone): string {
  return TONE_CLASSES[tone];
}
