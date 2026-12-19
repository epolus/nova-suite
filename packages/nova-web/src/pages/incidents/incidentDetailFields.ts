/* SPDX-License-Identifier: AGPL-3.0-only */
import type { UpdateIncidentInput } from '@nova-suite/shared/schemas';
import type { Incident } from '../../api/client';

export const SIDEBAR_STORAGE_KEY = 'incident_detail_intelligence_sidebar_open';

export const EMPTY_FIELDS = {
  impact: '',
  urgency: '',
  status: '',
  pendingReason: '',
  assignmentGroupId: '',
  assignedTo: '',
  callerId: '',
  contactInfo: '',
  serviceId: '',
  configurationItemId: '',
  title: '',
  description: '',
  category: '',
  subcategory: '',
  categoryId: '',
  resolutionCodeId: '',
  resolutionNotes: '',
  relatedProblemId: '',
};

export type IncidentFields = typeof EMPTY_FIELDS;

export function buildFieldsFromIncident(i: Incident): IncidentFields {
  return {
    impact: i.impact,
    urgency: i.urgency,
    status: i.status,
    pendingReason: i.pending_reason || (i.status === 'pending' ? i.resolution_code : '') || '',
    assignmentGroupId: i.assignment_group_id || '',
    assignedTo: i.assigned_to || '',
    callerId: i.caller_id || '',
    contactInfo: i.contact_info || '',
    serviceId: i.service_id || '',
    configurationItemId: i.configuration_item_id || '',
    title: i.title,
    description: i.description || '',
    category: i.category || '',
    subcategory: i.subcategory || '',
    categoryId: i.category_id || '',
    resolutionCodeId: i.resolution_code_id || '',
    resolutionNotes: i.resolution_notes || '',
    relatedProblemId: '',
  };
}

export function buildIncidentUpdates(fields: IncidentFields, inc: Incident): UpdateIncidentInput {
  const updates: UpdateIncidentInput = {};
  if (fields.impact !== inc.impact) {
    updates.impact = fields.impact as NonNullable<UpdateIncidentInput['impact']>;
  }
  if (fields.urgency !== inc.urgency) {
    updates.urgency = fields.urgency as NonNullable<UpdateIncidentInput['urgency']>;
  }
  if (fields.status !== inc.status) {
    updates.status = fields.status as NonNullable<UpdateIncidentInput['status']>;
  }
  if (fields.title !== inc.title) updates.title = fields.title;
  if (fields.description !== (inc.description || '')) updates.description = fields.description || null;
  const nextCategoryId = fields.categoryId || null;
  if (nextCategoryId !== (inc.category_id || null)) {
    updates.category_id = nextCategoryId;
  } else {
    if (fields.category !== (inc.category || '')) updates.category = fields.category || null;
    if (fields.subcategory !== (inc.subcategory || '')) updates.subcategory = fields.subcategory || null;
  }
  const nextResolutionCodeId = fields.resolutionCodeId || null;
  if (nextResolutionCodeId !== (inc.resolution_code_id || null)) {
    updates.resolution_code_id = nextResolutionCodeId;
  }
  if (fields.contactInfo !== (inc.contact_info || '')) updates.contact_info = fields.contactInfo || null;
  const currentPending = inc.pending_reason || (inc.status === 'pending' ? inc.resolution_code : '') || '';
  if (fields.pendingReason !== currentPending) updates.pending_reason = fields.pendingReason || null;

  const newAgId = fields.assignmentGroupId || null;
  if (newAgId !== (inc.assignment_group_id || null)) updates.assignment_group_id = newAgId;

  const newAssignedTo = fields.assignedTo || null;
  if (newAssignedTo !== (inc.assigned_to || null)) updates.assigned_to = newAssignedTo;

  const newCallerId = fields.callerId || null;
  if (newCallerId !== (inc.caller_id || null)) updates.caller_id = newCallerId;

  const newServiceId = fields.serviceId || null;
  if (newServiceId !== (inc.service_id || null)) updates.service_id = newServiceId;

  const newCiId = fields.configurationItemId || null;
  if (newCiId !== (inc.configuration_item_id || null)) updates.configuration_item_id = newCiId;

  if (
    (fields.status === 'resolved' || inc.status === 'resolved') &&
    fields.resolutionNotes !== (inc.resolution_notes || '')
  ) {
    updates.resolution_notes = fields.resolutionNotes || null;
  }

  return updates;
}

export function hasIncidentFormChanges(
  fields: IncidentFields,
  inc: Incident,
  linkedProblemIds: string[],
): boolean {
  if (Object.keys(buildIncidentUpdates(fields, inc)).length > 0) return true;
  const currentPrimaryProblemId = linkedProblemIds[0] || '';
  const nextPrimaryProblemId = fields.relatedProblemId || '';
  return currentPrimaryProblemId !== nextPrimaryProblemId;
}

export function formatAttachmentSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export type NewIncidentFormState = {
  title: string;
  description: string;
  impact: string;
  urgency: string;
  callerId: string;
  contactInfo: string;
  assignmentGroupId: string;
  assignedTo: string;
  serviceId: string;
  configItemId: string;
  category: string;
  subcategory: string;
  categoryId: string;
  relatedProblemId: string;
};

export function buildNewIncidentBaseline(defaultCallerId: string): NewIncidentFormState {
  return {
    title: '',
    description: '',
    impact: 'medium',
    urgency: 'medium',
    callerId: defaultCallerId,
    contactInfo: '',
    assignmentGroupId: '',
    assignedTo: '',
    serviceId: '',
    configItemId: '',
    category: '',
    subcategory: '',
    categoryId: '',
    relatedProblemId: '',
  };
}

export function hasNewIncidentFormChanges(
  form: NewIncidentFormState,
  baseline: NewIncidentFormState,
): boolean {
  return JSON.stringify(form) !== JSON.stringify(baseline);
}
