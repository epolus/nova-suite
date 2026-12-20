/* SPDX-License-Identifier: AGPL-3.0-only */
import type { Request } from 'express';

function normalizeRole(role: string): string {
  return role.trim().toLowerCase();
}

function readRoles(req: Request): string[] {
  return Array.isArray(req.user?.roles)
    ? (req.user!.roles as string[]).map(normalizeRole)
    : [];
}

export function hasAnyRole(req: Request, roles: string[]): boolean {
  const userRoles = readRoles(req);
  return roles.map(normalizeRole).some((role) => userRoles.includes(role));
}

export function isAdminRole(req: Request): boolean {
  return hasAnyRole(req, ['admin']);
}

export function isFulfillerRole(req: Request): boolean {
  return hasAnyRole(req, ['admin', 'fulfiller', 'incident_manager', 'major_incident_manager']);
}

export function canReadAllIncidents(req: Request): boolean {
  return hasAnyRole(req, [
    'admin',
    'fulfiller',
    'incident_manager',
    'major_incident_manager',
    'incident_read',
  ]);
}

export function canWriteIncidents(req: Request): boolean {
  return isFulfillerRole(req);
}

/** Alert list and correlation hints. */
export function canViewAlerts(req: Request): boolean {
  return hasAnyRole(req, ['admin', 'event_operator', 'event_manager']);
}

/** Create and edit alert definitions. */
export function canManageAlertDefinitions(req: Request): boolean {
  return hasAnyRole(req, ['admin', 'event_manager']);
}

/** Full CMDB inventory visibility. */
export function hasConfigurationRole(req: Request): boolean {
  return hasAnyRole(req, ['admin', 'fulfiller', 'configuration_manager']);
}

/** Create and edit configuration items, relationships, and CI classes. */
export function canManageConfigurationItems(req: Request): boolean {
  return hasAnyRole(req, ['admin', 'configuration_manager']);
}

export function hasChangeRole(req: Request): boolean {
  return hasAnyRole(req, ['admin', 'fulfiller', 'change_manager']);
}

export function hasProblemRole(req: Request): boolean {
  return hasAnyRole(req, ['admin', 'fulfiller', 'problem']);
}

export function hasKnowledgeRole(req: Request): boolean {
  return hasAnyRole(req, ['admin', 'knowledge']);
}

export function hasReportingViewRole(req: Request): boolean {
  return hasAnyRole(req, ['admin', 'report_viewer', 'report_creator', 'report_admin']);
}

export function hasReportingCreateRole(req: Request): boolean {
  return hasAnyRole(req, ['admin', 'report_creator', 'report_admin']);
}

export function hasReportingAdminRole(req: Request): boolean {
  return hasAnyRole(req, ['admin', 'report_admin']);
}

/** Checklist template admin (Admin → Checklists). */
export function canManageChecklistTemplates(req: Request): boolean {
  return hasAnyRole(req, ['admin', 'checklist_admin']);
}

/** View on-call rota calendar. */
export function canViewOnCallRota(req: Request): boolean {
  return hasAnyRole(req, ['admin', 'fulfiller', 'on_call_admin', 'on_call', 'event_manager', 'event_operator']);
}

/** Create / edit / delete on-call rota shifts. */
export function canManageOnCallRota(req: Request): boolean {
  return hasAnyRole(req, ['admin', 'on_call_admin']);
}

/** Accept, war room actions, postmortem edits, standalone major incident create. */
export function canManageMajorIncidents(req: Request): boolean {
  return hasAnyRole(req, ['admin', 'major_incident_manager']);
}

/** Continual improvement register. ESS users are excluded. */
export function canAccessImprovements(req: Request): boolean {
  return hasChangeRole(req) || hasProblemRole(req) || canManageMajorIncidents(req);
}
