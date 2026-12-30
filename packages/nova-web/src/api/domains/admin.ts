/* SPDX-License-Identifier: AGPL-3.0-only */
import type { AdminCreateUserInput, AdminUpdateUserInput } from '@nova-suite/shared/schemas';
import { request } from '../http';
import type { AdminUser, AssignmentGroupItem, AuditEvent, BusinessCalendar, BusinessHourRow, CompanyItem, ConfigDeploymentRun, ConfigPackageApplyResponse, ConfigPackageBundle, ConfigPackageExportResponse, ConfigPackageValidateResponse, CostCenterItem, CreateAssignmentGroupPayload, CustomFieldDefinition, CustomFieldEntityType, CustomFieldOption, DepartmentItem, HolidayRow, IncidentCategory, IncidentResolutionCode, LocationItem, NotificationEmailDelivery, NotificationEmailDeliverySummary, NotificationEmailFooter, NotificationRule, NotificationWebhook, ProcessItem, RoleItem, RuntimeHealth, ServiceAdminItem, SlaDefinition, SystemMetrics, UpdateAssignmentGroupPayload, WorkflowDefinition } from '../types';
import type { AutomationDryRunRequestContext, AutomationDryRunResult } from '../types/automationDryRun';

export const admin = {
  // Users
  users: (params: Record<string, string> = {}) => {
    const qs = new URLSearchParams(params);
    const suffix = qs.size ? `?${qs}` : '';
    return request<{
      users: AdminUser[];
      pagination?: { page: number; limit: number; total: number; total_pages: number };
    }>(`/admin/users${suffix}`);
  },
  createUser: (data: AdminCreateUserInput) =>
    request<{ id: string }>('/admin/users', { method: 'POST', body: JSON.stringify(data) }),
  updateUser: (id: string, data: AdminUpdateUserInput) =>
    request<{ success: boolean }>(`/admin/users/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteUser: (id: string) =>
    request<void>(`/admin/users/${id}`, { method: 'DELETE' }),
  // Roles
  roles: () => request<{ roles: RoleItem[] }>('/admin/roles'),
  createRole: (data: { name: string; description?: string }) =>
    request<{ id: string }>('/admin/roles', { method: 'POST', body: JSON.stringify(data) }),
  updateRole: (id: string, data: { name?: string; description?: string; is_active?: boolean }) =>
    request<{ success: boolean }>(`/admin/roles/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  // Departments
  departments: () => request<{ departments: DepartmentItem[] }>('/admin/departments'),
  createDepartment: (data: {
    name: string;
    description?: string;
    parent_department_id?: string;
    cost_center_id?: string;
    manager_id?: string | null;
    external_id?: string | null;
  }) =>
    request<{ id: string }>('/admin/departments', { method: 'POST', body: JSON.stringify(data) }),
  updateDepartment: (id: string, data: {
    name?: string;
    description?: string;
    parent_department_id?: string;
    cost_center_id?: string;
    manager_id?: string | null;
    external_id?: string | null;
    is_active?: boolean;
  }) =>
    request<{ success: boolean }>(`/admin/departments/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  // Cost Centers
  costCenters: () => request<{ cost_centers: CostCenterItem[] }>('/admin/cost-centers'),
  createCostCenter: (data: {
    code: string;
    name: string;
    description?: string;
    responsible_user_id?: string | null;
  }) =>
    request<{ id: string }>('/admin/cost-centers', { method: 'POST', body: JSON.stringify(data) }),
  updateCostCenter: (id: string, data: {
    code?: string;
    name?: string;
    description?: string;
    is_active?: boolean;
    responsible_user_id?: string | null;
  }) =>
    request<{ success: boolean }>(`/admin/cost-centers/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  // Companies
  companies: () => request<{ companies: CompanyItem[] }>('/admin/companies'),
  createCompany: (data: Partial<CompanyItem>) =>
    request<{ id: string }>('/admin/companies', { method: 'POST', body: JSON.stringify(data) }),
  updateCompany: (id: string, data: Partial<CompanyItem>) =>
    request<{ success: boolean }>(`/admin/companies/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  // Locations
  locations: () => request<{ locations: LocationItem[] }>('/admin/locations'),
  createLocation: (data: Partial<LocationItem>) =>
    request<{ id: string }>('/admin/locations', { method: 'POST', body: JSON.stringify(data) }),
  updateLocation: (id: string, data: Partial<LocationItem>) =>
    request<{ success: boolean }>(`/admin/locations/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  // Processes
  processes: () => request<{ processes: ProcessItem[] }>('/admin/processes'),
  createProcess: (data: { name: string; description?: string }) =>
    request<{ id: string }>('/admin/processes', { method: 'POST', body: JSON.stringify(data) }),
  updateProcess: (id: string, data: { name?: string; description?: string; is_active?: boolean }) =>
    request<{ success: boolean }>(`/admin/processes/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  // Assignment Groups
  assignmentGroups: () => request<{ assignment_groups: AssignmentGroupItem[] }>('/admin/assignment-groups'),
  createAssignmentGroup: (data: CreateAssignmentGroupPayload) =>
    request<{ id: string }>('/admin/assignment-groups', { method: 'POST', body: JSON.stringify(data) }),
  updateAssignmentGroup: (id: string, data: UpdateAssignmentGroupPayload) =>
    request<{ success: boolean }>(`/admin/assignment-groups/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  // Services
  services: () => request<{ services: ServiceAdminItem[] }>('/admin/services'),
  createService: (data: { name: string; description?: string; assignment_group_id?: string | null; cmdb_ci_id?: string | null; create_cmdb_ci?: boolean }) =>
    request<{ id: string }>('/admin/services', { method: 'POST', body: JSON.stringify(data) }),
  updateService: (id: string, data: { name?: string; description?: string; is_active?: boolean; assignment_group_id?: string | null; cmdb_ci_id?: string | null; create_cmdb_ci?: boolean }) =>
    request<{ success: boolean }>(`/admin/services/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  // SLA Definitions
  slaDefinitions: () => request<{ sla_definitions: SlaDefinition[] }>('/admin/sla-definitions'),
  createSlaDefinition: (data: Partial<SlaDefinition>) =>
    request<{ id: string }>('/admin/sla-definitions', { method: 'POST', body: JSON.stringify(data) }),
  updateSlaDefinition: (id: string, data: Partial<SlaDefinition>) =>
    request<{ success: boolean }>(`/admin/sla-definitions/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteSlaDefinition: (id: string) =>
    request<{ success: boolean }>(`/admin/sla-definitions/${id}`, { method: 'DELETE' }),
  // Business calendars
  businessCalendars: () => request<{ business_calendars: BusinessCalendar[] }>('/admin/business-calendars'),
  businessCalendar: (id: string) => request<BusinessCalendar>(`/admin/business-calendars/${id}`),
  createBusinessCalendar: (data: Partial<BusinessCalendar> & { hours?: BusinessHourRow[]; holidays?: HolidayRow[] }) =>
    request<{ id: string }>('/admin/business-calendars', { method: 'POST', body: JSON.stringify(data) }),
  updateBusinessCalendar: (id: string, data: Partial<BusinessCalendar> & { hours?: BusinessHourRow[]; holidays?: HolidayRow[] }) =>
    request<{ success: boolean }>(`/admin/business-calendars/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteBusinessCalendar: (id: string) =>
    request<{ success: boolean }>(`/admin/business-calendars/${id}`, { method: 'DELETE' }),
  // Notification Rules
  notificationRules: () => request<{ notification_rules: NotificationRule[] }>('/admin/notification-rules'),
  createNotificationRule: (data: Partial<NotificationRule>) =>
    request<{ id: string }>('/admin/notification-rules', { method: 'POST', body: JSON.stringify(data) }),
  updateNotificationRule: (id: string, data: Partial<NotificationRule>) =>
    request<{ success: boolean }>(`/admin/notification-rules/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteNotificationRule: (id: string) =>
    request<{ success: boolean }>(`/admin/notification-rules/${id}`, { method: 'DELETE' }),
  testNotificationRule: (id: string, data?: { entity_id?: string }) =>
    request<{ success: boolean; workflow_id: string; entity_id: string }>(
      `/admin/notification-rules/${id}/test`,
      { method: 'POST', body: JSON.stringify(data || {}) },
    ),
  notificationWebhooks: () =>
    request<{ notification_webhooks: NotificationWebhook[] }>('/admin/notification-webhooks'),
  createNotificationWebhook: (data: Partial<NotificationWebhook>) =>
    request<NotificationWebhook>('/admin/notification-webhooks', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  updateNotificationWebhook: (id: string, data: Partial<NotificationWebhook>) =>
    request<{ success: boolean }>(`/admin/notification-webhooks/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
  deleteNotificationWebhook: (id: string) =>
    request<{ success: boolean }>(`/admin/notification-webhooks/${id}`, { method: 'DELETE' }),
  testNotificationWebhook: (id: string) =>
    request<{ success: boolean; status?: number }>(`/admin/notification-webhooks/${id}/test`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),
  notificationEmailFooters: () =>
    request<{ notification_email_footers: NotificationEmailFooter[] }>('/admin/notification-email-footers'),
  createNotificationEmailFooter: (data: Partial<NotificationEmailFooter> & { templates: NotificationEmailFooter['templates'] }) =>
    request<{ id: string }>('/admin/notification-email-footers', { method: 'POST', body: JSON.stringify(data) }),
  updateNotificationEmailFooter: (id: string, data: Partial<NotificationEmailFooter>) =>
    request<{ success: boolean }>(`/admin/notification-email-footers/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteNotificationEmailFooter: (id: string) =>
    request<{ success: boolean }>(`/admin/notification-email-footers/${id}`, { method: 'DELETE' }),
  notificationEmailDeliveries: (params: { status?: string; trigger_key?: string; recipient?: string; limit?: number } = {}) => {
    const qs = new URLSearchParams();
    if (params.status) qs.set('status', params.status);
    if (params.trigger_key) qs.set('trigger_key', params.trigger_key);
    if (params.recipient) qs.set('recipient', params.recipient);
    if (params.limit !== undefined) qs.set('limit', String(params.limit));
    return request<{ deliveries: NotificationEmailDelivery[]; summary: NotificationEmailDeliverySummary[] }>(
      `/admin/notification-email-deliveries${qs.size > 0 ? `?${qs}` : ''}`,
    );
  },
  // Configuration packages
  exportCatalogItemPackage: (id: string) =>
    request<ConfigPackageExportResponse>(`/admin/config-packages/export/catalog/items/${id}`),
  exportCatalogPackage: () =>
    request<ConfigPackageExportResponse>('/admin/config-packages/export/catalog'),
  exportNotificationRulePackage: (id: string) =>
    request<ConfigPackageExportResponse>(`/admin/config-packages/export/notifications/rules/${id}`),
  exportNotificationPackage: () =>
    request<ConfigPackageExportResponse>('/admin/config-packages/export/notifications'),
  exportDataSourcePackage: (id: string) =>
    request<ConfigPackageExportResponse>(`/admin/config-packages/export/data-sources/sources/${id}`),
  exportDataSourcesPackage: () =>
    request<ConfigPackageExportResponse>('/admin/config-packages/export/data-sources'),
  validateConfigPackage: (bundle: ConfigPackageBundle) =>
    request<ConfigPackageValidateResponse>('/admin/config-packages/validate', {
      method: 'POST',
      body: JSON.stringify({ package: bundle }),
    }),
  applyConfigPackage: (bundle: ConfigPackageBundle) =>
    request<ConfigPackageApplyResponse>('/admin/config-packages/apply', {
      method: 'POST',
      body: JSON.stringify({ package: bundle }),
    }),
  configPackageRuns: () => request<{ runs: ConfigDeploymentRun[] }>('/admin/config-packages/runs'),
  // Workflow builder definitions
  workflowDefinitions: () =>
    request<{ workflow_definitions: WorkflowDefinition[] }>('/admin/workflow-definitions'),
  workflowDefinition: (id: string) =>
    request<{ workflow_definition: WorkflowDefinition }>(`/admin/workflow-definitions/${id}`),
  createWorkflowDefinition: (data: {
    name: string;
    workflow_type: string;
    draft_definition: Record<string, unknown>;
  }) =>
    request<{ id: string }>('/admin/workflow-definitions', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  updateWorkflowDefinition: (id: string, data: {
    name?: string;
    workflow_type?: string;
    draft_definition?: Record<string, unknown>;
    is_active?: boolean;
  }) =>
    request<{ success: boolean }>(`/admin/workflow-definitions/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
  publishWorkflowDefinition: (id: string, data?: { draft_definition?: Record<string, unknown> }) =>
    request<{ success: boolean }>(`/admin/workflow-definitions/${id}/publish`, {
      method: 'POST',
      body: JSON.stringify(data || {}),
    }),
  duplicateWorkflowDefinition: (id: string) =>
    request<{ id: string }>(`/admin/workflow-definitions/${id}/duplicate`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),
  dryRunAutomation: (data: {
    automation_config: Record<string, unknown>;
    request_context?: AutomationDryRunRequestContext;
  }) =>
    request<AutomationDryRunResult>('/admin/automation/dry-run', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  auditEvents: (limit = 200) =>
    request<{ events: AuditEvent[] }>(`/admin/audit-events?limit=${limit}`),
  runtimeHealth: () =>
    request<RuntimeHealth>('/admin/runtime-health'),
  systemMetrics: () =>
    request<SystemMetrics>('/admin/system-metrics'),
  // Incident classification
  incidentCategories: () =>
    request<{ categories: IncidentCategory[] }>('/admin/incident-categories'),
  createIncidentCategory: (data: {
    name: string;
    description?: string | null;
    parent_id?: string | null;
    is_active?: boolean;
  }) =>
    request<{ id: string }>('/admin/incident-categories', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  updateIncidentCategory: (id: string, data: {
    name?: string;
    description?: string | null;
    parent_id?: string | null;
    is_active?: boolean;
  }) =>
    request<{ success: boolean }>(`/admin/incident-categories/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
  deleteIncidentCategory: (id: string) =>
    request<{ success: boolean }>(`/admin/incident-categories/${id}`, { method: 'DELETE' }),
  incidentResolutionCodes: () =>
    request<{ resolution_codes: IncidentResolutionCode[] }>('/admin/incident-resolution-codes'),
  createIncidentResolutionCode: (data: { code: string; label: string; is_active?: boolean }) =>
    request<{ id: string }>('/admin/incident-resolution-codes', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  updateIncidentResolutionCode: (id: string, data: {
    code?: string;
    label?: string;
    is_active?: boolean;
  }) =>
    request<{ success: boolean }>(`/admin/incident-resolution-codes/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
  deleteIncidentResolutionCode: (id: string) =>
    request<{ success: boolean }>(`/admin/incident-resolution-codes/${id}`, { method: 'DELETE' }),
  // Custom fields
  fieldDefinitions: (entityType: CustomFieldEntityType) =>
    request<{ definitions: CustomFieldDefinition[] }>(
      `/admin/field-definitions?entity_type=${encodeURIComponent(entityType)}`,
    ),
  createFieldDefinition: (data: {
    entity_type: CustomFieldEntityType;
    field_key: string;
    label: string;
    field_type: string;
    config?: Record<string, unknown>;
    required_on?: string;
    sort_order?: number;
    is_active?: boolean;
    options?: CustomFieldOption[];
  }) =>
    request<{ id: string }>('/admin/field-definitions', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  updateFieldDefinition: (id: string, data: {
    label?: string;
    field_type?: string;
    config?: Record<string, unknown>;
    required_on?: string;
    sort_order?: number;
    is_active?: boolean;
    options?: CustomFieldOption[];
  }) =>
    request<{ success: boolean }>(`/admin/field-definitions/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
  deleteFieldDefinition: (id: string) =>
    request<{ success: boolean }>(`/admin/field-definitions/${id}`, { method: 'DELETE' }),
  priorityMatrix: () => request<{ matrix: Array<{ impact: string; urgency: string; priority: number }> }>('/admin/priority-matrix'),
  savePriorityMatrix: (matrix: Array<{ impact: string; urgency: string; priority: number }>) =>
    request('/admin/priority-matrix', { method: 'PUT', body: JSON.stringify({ matrix }) }),
  incidentAssignmentRules: () => request<{ rules: Array<Record<string, unknown>> }>('/admin/incident-assignment-rules'),
  createIncidentAssignmentRule: (data: Record<string, unknown>) =>
    request('/admin/incident-assignment-rules', { method: 'POST', body: JSON.stringify(data) }),
  incidentTemplates: () => request<{ templates: Array<Record<string, unknown>> }>('/admin/incident-templates'),
  createIncidentTemplate: (data: Record<string, unknown>) =>
    request('/admin/incident-templates', { method: 'POST', body: JSON.stringify(data) }),
  updateIncidentTemplate: (id: string, data: Record<string, unknown>) =>
    request(`/admin/incident-templates/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteIncidentTemplate: (id: string) =>
    request<{ success: boolean }>(`/admin/incident-templates/${id}`, { method: 'DELETE' }),
  incidentSettings: () => request<{ strike_count: number; strike_wait_days: number; inactivity_hours: number; auto_close_days: number }>('/admin/incident-settings'),
  saveIncidentSettings: (data: Record<string, unknown>) =>
    request('/admin/incident-settings', { method: 'PUT', body: JSON.stringify(data) }),
  majorIncidentTriggerRules: () => request<{ rules: Array<Record<string, unknown>> }>('/admin/major-incident-trigger-rules'),
  createMajorIncidentTriggerRule: (data: Record<string, unknown>) =>
    request('/admin/major-incident-trigger-rules', { method: 'POST', body: JSON.stringify(data) }),
};
