/* SPDX-License-Identifier: AGPL-3.0-only */
import type { Incident } from '@/api/client';

export const INCIDENT_STATUS_OPTIONS = [
  'active',
  'all',
  'new',
  'assigned',
  'in_progress',
  'pending',
  'resolved',
  'closed',
  'cancelled',
] as const;

export const INCIDENT_CSV_HEADERS: (keyof Incident & string)[] = [
  'number', 'title', 'status', 'priority', 'impact', 'urgency', 'assigned_to_name', 'assignment_group_name',
  'caller_name', 'service_name', 'opened_via', 'company_name', 'sla_due_at', 'sla_breached', 'created_at', 'updated_at',
];

export const PRESETS_KEY = 'nova_filter_presets_incidents';

export const DEFAULT_COLS = ['number', 'title', 'priority', 'status', 'assigned_to_name', 'sla', 'created_at'];

export function createIncidentListParams(args: {
  statusFilter: string;
  assignedToMe: boolean;
  unassigned?: boolean;
  stale?: boolean;
  aging?: boolean;
  openedVia?: string;
  companyId?: string;
  slaBreached: boolean;
  slaState: string;
  search: string;
  sort: string;
  dir: string;
  columnFilters: Record<string, string>;
}): Record<string, string> {
  const apiParams: Record<string, string> = {};
  if (args.assignedToMe) {
    apiParams.assigned_to_me = 'true';
  }
  if (args.unassigned) apiParams.unassigned = 'true';
  if (args.stale) apiParams.stale = 'true';
  if (args.aging) apiParams.aging = 'true';
  if (args.openedVia) apiParams.opened_via = args.openedVia;
  if (args.companyId) apiParams.company_id = args.companyId;
  if (args.statusFilter === 'active') {
    apiParams.status_not_in = 'closed,cancelled';
  } else if (args.statusFilter !== 'all') {
    apiParams.status = args.statusFilter;
  }
  const slaState = args.slaState || (args.slaBreached ? 'breached' : '');
  if (slaState) apiParams.sla_state = slaState;
  if (args.search) apiParams.search = args.search;
  if (args.sort) {
    const sortKey = args.sort === 'sla' ? 'sla_due_at' : args.sort;
    apiParams.sort_by = sortKey;
    apiParams.sort_dir = args.dir;
  }
  for (const [col, val] of Object.entries(args.columnFilters)) {
    if (val) apiParams[`cf.${col}`] = val;
  }
  return apiParams;
}
