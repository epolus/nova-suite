/* SPDX-License-Identifier: AGPL-3.0-only */
import { createElement, type ReactNode } from 'react';
import type { useIncidentDetail } from './useIncidentDetail';

export type IncidentDetailState = ReturnType<typeof useIncidentDetail>;

/** Stable DOM ids/names for incident detail form controls. */
export const INCIDENT_FIELD = {
  assignmentGroupId: 'incident-assignment-group',
  assignedTo: 'incident-assigned-to',
  impact: 'incident-impact',
  urgency: 'incident-urgency',
  pendingReason: 'incident-pending-reason',
  pendingProblemId: 'incident-pending-problem',
  callerId: 'incident-caller',
  contactInfo: 'incident-contact-info',
  serviceId: 'incident-service',
  configurationItemId: 'incident-configuration-item',
  category: 'incident-category',
  subcategory: 'incident-subcategory',
  resolutionCodeId: 'incident-resolution-code',
  relatedProblemId: 'incident-related-problem',
  title: 'incident-title',
  description: 'incident-description',
  resolutionNotes: 'incident-resolution-notes',
  journalContent: 'incident-journal-content',
  journalType: 'incident-journal-type',
  journalVisible: 'incident-journal-visible',
} as const;

export function getInputCls(readonly: boolean): string {
  return `w-full px-3 py-2 border border-border rounded-lg bg-card text-sm text-foreground focus:ring-2 focus:ring-ring focus:border-ring outline-hidden${readonly ? ' bg-muted text-muted-foreground cursor-not-allowed' : ''}`;
}

/** Read-only captions are spans so Chrome does not see an unlabeled <label>. */
export function FieldCaption({
  htmlFor,
  hasControl,
  className,
  children,
}: {
  htmlFor: string;
  hasControl: boolean;
  className?: string;
  children: ReactNode;
}) {
  if (!hasControl) return createElement('span', { className }, children);
  return createElement('label', { htmlFor, className }, children);
}
