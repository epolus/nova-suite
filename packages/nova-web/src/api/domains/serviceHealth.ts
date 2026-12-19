/* SPDX-License-Identifier: AGPL-3.0-only */
import { request } from '../http';

export type ServiceHealthState = 'critical' | 'warning' | 'ok';

export type ServiceHealthItem = {
  id: string;
  name: string;
  description: string | null;
  assignment_group_id: string | null;
  assignment_group_name: string | null;
  health: ServiceHealthState;
  open_incidents: number;
  open_p1_p2: number;
  sla_breached: number;
  major_incidents: number;
  firing_alerts: number;
  critical_alerts: number;
  warning_alerts: number;
};

export type ServiceHealthDetail = ServiceHealthItem & {
  alerts_visible: boolean;
  incidents: Array<{
    id: string;
    number: string;
    title: string;
    status: string;
    priority: number;
    sla_due_at: string | null;
    sla_breached: boolean;
    company_name: string | null;
  }>;
  alerts: Array<{
    id: string;
    number: string;
    title: string;
    severity: string;
    configuration_item_id: string | null;
    ci_name: string | null;
    incident_id: string | null;
    incident_number: string | null;
  }>;
  changes: Array<{
    id: string;
    number: string;
    title: string;
    status: string;
    scheduled_start: string | null;
    scheduled_end: string | null;
  }>;
};

export type ServiceHealthList = {
  items: ServiceHealthItem[];
  breakdown: Record<ServiceHealthState, number>;
};

export const serviceHealth = {
  list: (params: {
    search?: string;
    severity?: ServiceHealthState | 'all';
    assignment_group_id?: string;
    company_id?: string;
  }) => {
    const qs = new URLSearchParams();
    if (params.search) qs.set('search', params.search);
    if (params.severity && params.severity !== 'all') qs.set('severity', params.severity);
    if (params.assignment_group_id) qs.set('assignment_group_id', params.assignment_group_id);
    if (params.company_id) qs.set('company_id', params.company_id);
    const suffix = qs.toString();
    return request<ServiceHealthList>(`/service-health${suffix ? `?${suffix}` : ''}`);
  },
  get: (id: string, filters?: { companyId?: string; assignmentGroupId?: string }) => {
    const qs = new URLSearchParams();
    if (filters?.companyId) qs.set('company_id', filters.companyId);
    if (filters?.assignmentGroupId) qs.set('assignment_group_id', filters.assignmentGroupId);
    const suffix = qs.toString();
    return request<{ service: ServiceHealthDetail }>(`/service-health/${id}${suffix ? `?${suffix}` : ''}`);
  },
};
