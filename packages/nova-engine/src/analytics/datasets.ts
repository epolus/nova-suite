/* SPDX-License-Identifier: AGPL-3.0-only */

import { AppError } from '../middleware/errorHandler';

export type ReportDatasetKey = 'incidents' | 'changes' | 'requests' | 'problems' | 'cmdb' | 'assets';

type FieldType = 'text' | 'number' | 'boolean' | 'timestamp';

export type DatasetField = {
  sql: string;
  type: FieldType;
  sortable?: boolean;
  groupable?: boolean;
};

export type DatasetSpec = {
  table: string;
  fields: Record<string, DatasetField>;
};

export const ANALYTICS_DATASETS: Record<ReportDatasetKey, DatasetSpec> = {
  incidents: {
    table: 'incidents',
    fields: {
      id: { sql: 't.id', type: 'text' },
      number: { sql: 't.number', type: 'text', sortable: true },
      title: { sql: 't.title', type: 'text', sortable: true, groupable: true },
      status: { sql: 't.status', type: 'text', sortable: true, groupable: true },
      priority: { sql: 't.priority', type: 'number', sortable: true, groupable: true },
      category: { sql: 't.category', type: 'text', sortable: true, groupable: true },
      sla_breached: { sql: 't.sla_breached', type: 'boolean', sortable: true, groupable: true },
      created_at: { sql: 't.created_at', type: 'timestamp', sortable: true },
      updated_at: { sql: 't.updated_at', type: 'timestamp', sortable: true },
      resolved_at: { sql: 't.resolved_at', type: 'timestamp', sortable: true },
      assigned_to: { sql: 't.assigned_to', type: 'text', groupable: true },
      caller_id: { sql: 't.caller_id', type: 'text', groupable: true },
      assignment_group_id: { sql: 't.assignment_group_id', type: 'text', groupable: true },
      configuration_item_id: { sql: 't.configuration_item_id', type: 'text', groupable: true },
      company_id: { sql: 't.company_id', type: 'text', groupable: true },
      opened_via: { sql: 't.opened_via', type: 'text', sortable: true, groupable: true },
    },
  },
  changes: {
    table: 'changes',
    fields: {
      id: { sql: 't.id', type: 'text' },
      number: { sql: 't.number', type: 'text', sortable: true },
      title: { sql: 't.title', type: 'text', sortable: true, groupable: true },
      status: { sql: 't.status', type: 'text', sortable: true, groupable: true },
      risk_level: { sql: 't.risk_level', type: 'text', sortable: true, groupable: true },
      priority: { sql: 't.priority', type: 'text', sortable: true, groupable: true },
      success: { sql: 't.success', type: 'boolean', sortable: true, groupable: true },
      created_at: { sql: 't.created_at', type: 'timestamp', sortable: true },
      updated_at: { sql: 't.updated_at', type: 'timestamp', sortable: true },
      scheduled_start: { sql: 't.scheduled_start', type: 'timestamp', sortable: true },
      scheduled_end: { sql: 't.scheduled_end', type: 'timestamp', sortable: true },
      assigned_to: { sql: 't.assigned_to', type: 'text', groupable: true },
      requested_by: { sql: 't.requested_by', type: 'text', groupable: true },
    },
  },
  requests: {
    table: 'requests',
    fields: {
      id: { sql: 't.id', type: 'text' },
      number: { sql: 't.number', type: 'text', sortable: true },
      status: { sql: 't.status', type: 'text', sortable: true, groupable: true },
      priority: { sql: 't.priority', type: 'text', sortable: true, groupable: true },
      service_item_id: { sql: 't.service_item_id', type: 'text', groupable: true },
      requester_id: { sql: 't.requester_id', type: 'text', groupable: true },
      requested_for: { sql: 't.requested_for', type: 'text', groupable: true },
      approved_at: { sql: 't.approved_at', type: 'timestamp', sortable: true },
      created_at: { sql: 't.created_at', type: 'timestamp', sortable: true },
      updated_at: { sql: 't.updated_at', type: 'timestamp', sortable: true },
    },
  },
  problems: {
    table: 'problems',
    fields: {
      id: { sql: 't.id', type: 'text' },
      number: { sql: 't.number', type: 'text', sortable: true },
      title: { sql: 't.title', type: 'text', sortable: true, groupable: true },
      status: { sql: 't.status', type: 'text', sortable: true, groupable: true },
      priority: { sql: 't.priority', type: 'text', sortable: true, groupable: true },
      created_at: { sql: 't.created_at', type: 'timestamp', sortable: true },
      updated_at: { sql: 't.updated_at', type: 'timestamp', sortable: true },
      resolved_at: { sql: 't.resolved_at', type: 'timestamp', sortable: true },
      category: { sql: 't.category', type: 'text', sortable: true, groupable: true },
      sla_breached: { sql: 't.sla_breached', type: 'boolean', sortable: true, groupable: true },
      assigned_to: { sql: 't.assigned_to', type: 'text', groupable: true },
      assignment_group_id: { sql: 't.assignment_group_id', type: 'text', groupable: true },
      affected_ci: { sql: 't.affected_ci', type: 'text', groupable: true },
    },
  },
  cmdb: {
    table: 'configuration_items',
    fields: {
      id: { sql: 't.id', type: 'text' },
      name: { sql: 't.name', type: 'text', sortable: true, groupable: true },
      display_name: { sql: 't.display_name', type: 'text', sortable: true },
      status: { sql: 't.status', type: 'text', sortable: true, groupable: true },
      environment: { sql: 't.environment', type: 'text', sortable: true, groupable: true },
      is_active: { sql: 't.is_active', type: 'boolean', sortable: true, groupable: true },
      class_id: { sql: 't.class_id', type: 'text', groupable: true },
      managed_by: { sql: 't.managed_by', type: 'text', groupable: true },
      assigned_to: { sql: 't.assigned_to', type: 'text', groupable: true },
      supported_by: { sql: 't.supported_by', type: 'text', groupable: true },
      location_id: { sql: 't.location_id', type: 'text', groupable: true },
      external_id_1: { sql: 't.external_id_1', type: 'text', sortable: true },
      created_at: { sql: 't.created_at', type: 'timestamp', sortable: true },
      updated_at: { sql: 't.updated_at', type: 'timestamp', sortable: true },
    },
  },
  assets: {
    table: 'assets',
    fields: {
      id: { sql: 't.id', type: 'text' },
      asset_tag: { sql: 't.asset_tag', type: 'text', sortable: true },
      name: { sql: 't.name', type: 'text', sortable: true, groupable: true },
      category: { sql: 't.category', type: 'text', sortable: true, groupable: true },
      status: { sql: 't.status', type: 'text', sortable: true, groupable: true },
      owner_user_id: { sql: 't.owner_user_id', type: 'text', groupable: true },
      linked_ci_id: { sql: 't.linked_ci_id', type: 'text', groupable: true },
      vendor_name: { sql: 't.vendor_name', type: 'text', sortable: true, groupable: true },
      purchase_cost: { sql: 't.purchase_cost', type: 'number', sortable: true },
      purchase_currency: { sql: 't.purchase_currency', type: 'text', groupable: true },
      purchase_date: { sql: 't.purchase_date', type: 'timestamp', sortable: true },
      warranty_expires_at: { sql: 't.warranty_expires_at', type: 'timestamp', sortable: true },
      contract_ref: { sql: 't.contract_ref', type: 'text', sortable: true },
      created_at: { sql: 't.created_at', type: 'timestamp', sortable: true },
      updated_at: { sql: 't.updated_at', type: 'timestamp', sortable: true },
    },
  },
};

export function ensureDataset(dataset: string): DatasetSpec {
  if (!(dataset in ANALYTICS_DATASETS)) {
    throw new AppError(400, `Unsupported dataset "${dataset}"`);
  }
  return ANALYTICS_DATASETS[dataset as ReportDatasetKey];
}

export function isReportDatasetKey(value: string): value is ReportDatasetKey {
  return value in ANALYTICS_DATASETS;
}
