/* SPDX-License-Identifier: AGPL-3.0-only */
import type { ReportDatasetKey, ReportKpiMetric } from '../../api/client';

export const DATASET_LABELS: Record<ReportDatasetKey, string> = {
  incidents: 'Incidents',
  changes: 'Changes',
  requests: 'Requests',
  problems: 'Problems',
  cmdb: 'CMDB',
  assets: 'Assets',
};

type DatasetFieldConfig = {
  key: string;
  label: string;
  type: 'text' | 'number' | 'boolean' | 'timestamp';
  sortable?: boolean;
  groupable?: boolean;
};

export const DATASET_FIELDS: Record<ReportDatasetKey, DatasetFieldConfig[]> = {
  incidents: [
    { key: 'id', label: 'ID', type: 'text' },
    { key: 'number', label: 'Number', type: 'text', sortable: true },
    { key: 'title', label: 'Title', type: 'text', groupable: true },
    { key: 'status', label: 'Status', type: 'text', sortable: true, groupable: true },
    { key: 'priority', label: 'Priority', type: 'number', sortable: true, groupable: true },
    { key: 'category', label: 'Category', type: 'text', groupable: true },
    { key: 'sla_breached', label: 'SLA breached', type: 'boolean', sortable: true, groupable: true },
    { key: 'created_at', label: 'Created at', type: 'timestamp', sortable: true },
    { key: 'updated_at', label: 'Updated at', type: 'timestamp', sortable: true },
    { key: 'resolved_at', label: 'Resolved at', type: 'timestamp', sortable: true },
    { key: 'assignment_group_id', label: 'Assignment group', type: 'text', groupable: true },
    { key: 'configuration_item_id', label: 'CI', type: 'text', groupable: true },
    { key: 'company_id', label: 'Company', type: 'text', groupable: true },
    { key: 'opened_via', label: 'Channel', type: 'text', sortable: true, groupable: true },
    { key: 'caller_id', label: 'Caller', type: 'text', groupable: true },
  ],
  changes: [
    { key: 'id', label: 'ID', type: 'text' },
    { key: 'number', label: 'Number', type: 'text', sortable: true },
    { key: 'title', label: 'Title', type: 'text', groupable: true },
    { key: 'status', label: 'Status', type: 'text', sortable: true, groupable: true },
    { key: 'risk_level', label: 'Risk level', type: 'text', sortable: true, groupable: true },
    { key: 'priority', label: 'Priority', type: 'text', sortable: true, groupable: true },
    { key: 'success', label: 'Success', type: 'boolean', groupable: true },
    { key: 'created_at', label: 'Created at', type: 'timestamp', sortable: true },
    { key: 'scheduled_start', label: 'Scheduled start', type: 'timestamp', sortable: true },
    { key: 'scheduled_end', label: 'Scheduled end', type: 'timestamp', sortable: true },
  ],
  requests: [
    { key: 'id', label: 'ID', type: 'text' },
    { key: 'number', label: 'Number', type: 'text', sortable: true },
    { key: 'status', label: 'Status', type: 'text', sortable: true, groupable: true },
    { key: 'priority', label: 'Priority', type: 'text', sortable: true, groupable: true },
    { key: 'service_item_id', label: 'Service item', type: 'text', groupable: true },
    { key: 'requester_id', label: 'Requester', type: 'text', groupable: true },
    { key: 'requested_for', label: 'Requested for', type: 'text', groupable: true },
    { key: 'approved_at', label: 'Approved at', type: 'timestamp', sortable: true },
    { key: 'created_at', label: 'Created at', type: 'timestamp', sortable: true },
    { key: 'updated_at', label: 'Updated at', type: 'timestamp', sortable: true },
  ],
  problems: [
    { key: 'id', label: 'ID', type: 'text' },
    { key: 'number', label: 'Number', type: 'text', sortable: true },
    { key: 'title', label: 'Title', type: 'text', groupable: true },
    { key: 'status', label: 'Status', type: 'text', sortable: true, groupable: true },
    { key: 'priority', label: 'Priority', type: 'text', sortable: true, groupable: true },
    { key: 'category', label: 'Category', type: 'text', sortable: true, groupable: true },
    { key: 'sla_breached', label: 'SLA breached', type: 'boolean', sortable: true, groupable: true },
    { key: 'assigned_to', label: 'Assigned to', type: 'text', groupable: true },
    { key: 'assignment_group_id', label: 'Assignment group', type: 'text', groupable: true },
    { key: 'affected_ci', label: 'Affected CI', type: 'text', groupable: true },
    { key: 'created_at', label: 'Created at', type: 'timestamp', sortable: true },
    { key: 'updated_at', label: 'Updated at', type: 'timestamp', sortable: true },
    { key: 'resolved_at', label: 'Resolved at', type: 'timestamp', sortable: true },
  ],
  cmdb: [
    { key: 'id', label: 'ID', type: 'text' },
    { key: 'name', label: 'Name', type: 'text', sortable: true, groupable: true },
    { key: 'display_name', label: 'Display name', type: 'text', sortable: true },
    { key: 'status', label: 'Status', type: 'text', sortable: true, groupable: true },
    { key: 'environment', label: 'Environment', type: 'text', sortable: true, groupable: true },
    { key: 'is_active', label: 'Active', type: 'boolean', sortable: true, groupable: true },
    { key: 'class_id', label: 'Class', type: 'text', groupable: true },
    { key: 'managed_by', label: 'Managed by', type: 'text', groupable: true },
    { key: 'assigned_to', label: 'Assigned to', type: 'text', groupable: true },
    { key: 'supported_by', label: 'Supported by', type: 'text', groupable: true },
    { key: 'location_id', label: 'Location', type: 'text', groupable: true },
    { key: 'external_id_1', label: 'External ID', type: 'text', sortable: true },
    { key: 'created_at', label: 'Created at', type: 'timestamp', sortable: true },
    { key: 'updated_at', label: 'Updated at', type: 'timestamp', sortable: true },
  ],
  assets: [
    { key: 'id', label: 'ID', type: 'text' },
    { key: 'asset_tag', label: 'Asset tag', type: 'text', sortable: true },
    { key: 'name', label: 'Name', type: 'text', sortable: true, groupable: true },
    { key: 'category', label: 'Category', type: 'text', sortable: true, groupable: true },
    { key: 'status', label: 'Status', type: 'text', sortable: true, groupable: true },
    { key: 'owner_user_id', label: 'Owner', type: 'text', groupable: true },
    { key: 'linked_ci_id', label: 'Linked CI', type: 'text', groupable: true },
    { key: 'vendor_name', label: 'Vendor', type: 'text', sortable: true, groupable: true },
    { key: 'purchase_cost', label: 'Purchase cost', type: 'number', sortable: true },
    { key: 'purchase_currency', label: 'Currency', type: 'text', groupable: true },
    { key: 'purchase_date', label: 'Purchase date', type: 'timestamp', sortable: true },
    { key: 'warranty_expires_at', label: 'Warranty expires', type: 'timestamp', sortable: true },
    { key: 'contract_ref', label: 'Contract', type: 'text', sortable: true },
    { key: 'created_at', label: 'Created at', type: 'timestamp', sortable: true },
    { key: 'updated_at', label: 'Updated at', type: 'timestamp', sortable: true },
  ],
};

export const KPI_METRICS: Array<{ value: ReportKpiMetric; label: string }> = [
  { value: 'count', label: 'Count' },
  { value: 'avg', label: 'Average' },
  { value: 'sum', label: 'Sum' },
];
