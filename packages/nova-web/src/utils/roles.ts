/* SPDX-License-Identifier: AGPL-3.0-only */
const AGENT_ROLES = new Set([
  'admin',
  'fulfiller',
  'major_incident_manager',
  'configuration_manager',
  'catalog_designer',
  'credential_manager',
  'change_manager',
  'problem_manager',
  'report_viewer',
  'report_creator',
  'report_admin',
  'event_operator',
  'event_manager',
  'data_manager',
  'checklist_admin',
  'on_call_admin',
  'on_call',
  'problem',
  'knowledge',
  'incident_read',
  'incident_manager',
]);

type RoleList = string[] | undefined;

function normalizeRole(role: string): string {
  return role.trim().toLowerCase();
}

function safeRoles(roles: RoleList): string[] {
  return Array.isArray(roles) ? roles.map(normalizeRole) : [];
}

export function hasRole(roles: RoleList, role: string): boolean {
  return safeRoles(roles).includes(normalizeRole(role));
}

export function isAgentRole(roles: RoleList = []): boolean {
  return safeRoles(roles).some((role) => AGENT_ROLES.has(role));
}

export function isAdminRole(roles: RoleList): boolean {
  return hasRole(roles, 'admin');
}

export function isCatalogDesignerRole(roles: RoleList): boolean {
  return hasRole(roles, 'catalog_designer');
}

export function isFulfillerRole(roles: RoleList): boolean {
  return hasAnyRole(roles, ['admin', 'fulfiller', 'incident_manager', 'major_incident_manager']);
}

export function canReadAllIncidents(roles: RoleList): boolean {
  return hasAnyRole(roles, [
    'admin',
    'fulfiller',
    'incident_manager',
    'major_incident_manager',
    'incident_read',
  ]);
}

export function isIncidentReadOnly(roles: RoleList): boolean {
  return hasRole(roles, 'incident_read') && !isFulfillerRole(roles);
}

/** Alert list and correlation hints. */
export function canViewAlerts(roles: RoleList): boolean {
  return hasAnyRole(roles, ['admin', 'event_operator', 'event_manager']);
}

/** Create and edit alert definitions. */
export function canManageAlertDefinitions(roles: RoleList): boolean {
  return hasAnyRole(roles, ['admin', 'event_manager']);
}

/** Full CMDB inventory visibility. */
export function hasConfigurationRole(roles: RoleList): boolean {
  return hasAnyRole(roles, ['admin', 'fulfiller', 'configuration_manager']);
}

/** Create and edit configuration items, relationships, and CI classes. */
export function canManageConfigurationItems(roles: RoleList): boolean {
  return hasAnyRole(roles, ['admin', 'configuration_manager']);
}

export function hasChangeRole(roles: RoleList): boolean {
  return hasAnyRole(roles, ['admin', 'fulfiller', 'change_manager']);
}

export function hasProblemRole(roles: RoleList): boolean {
  return hasAnyRole(roles, ['admin', 'fulfiller', 'problem', 'problem_manager']);
}

export function canReadReleases(roles: RoleList): boolean {
  return hasAnyRole(roles, ['admin', 'fulfiller', 'change_manager', 'incident_manager', 'major_incident_manager']);
}

export function hasKnowledgeRole(roles: RoleList): boolean {
  return hasAnyRole(roles, ['admin', 'knowledge']);
}

export function hasReportingViewRole(roles: RoleList): boolean {
  return hasAnyRole(roles, ['admin', 'report_viewer', 'report_creator', 'report_admin']);
}

export function hasReportingCreateRole(roles: RoleList): boolean {
  return hasAnyRole(roles, ['admin', 'report_creator', 'report_admin']);
}

/** Retention jobs under Admin → Data management. */
export function canManageData(roles: RoleList): boolean {
  return hasAnyRole(roles, ['admin', 'data_manager']);
}

/** Checklist templates under Admin → Checklists. */
export function canManageChecklistTemplates(roles: RoleList): boolean {
  return hasAnyRole(roles, ['admin', 'checklist_admin']);
}

/** View on-call rota calendar. */
export function canViewOnCallRota(roles: RoleList): boolean {
  return hasAnyRole(roles, ['admin', 'fulfiller', 'on_call_admin', 'on_call', 'event_manager', 'event_operator']);
}

/** Create / edit / delete on-call rota shifts. */
export function canManageOnCallRota(roles: RoleList): boolean {
  return hasAnyRole(roles, ['admin', 'on_call_admin']);
}

/** War room / postmortem edits (not read-only fulfiller). */
export function canManageMajorIncidents(roles: RoleList): boolean {
  return hasAnyRole(roles, ['admin', 'major_incident_manager']);
}

/** Promote from incident or create MI record (includes fulfiller). */
export function canCreateMajorIncidentRecord(roles: RoleList): boolean {
  return hasAnyRole(roles, ['admin', 'fulfiller', 'major_incident_manager']);
}

/** Continual improvement register. Matches the API: admin, fulfiller, change_manager, problem, major_incident_manager. */
export function canAccessImprovements(roles: RoleList): boolean {
  return hasAnyRole(roles, ['admin', 'fulfiller', 'change_manager', 'problem', 'major_incident_manager']);
}

export function hasAnyRole(roles: RoleList, required: string[]): boolean {
  return required.some((role) => hasRole(roles, role));
}
