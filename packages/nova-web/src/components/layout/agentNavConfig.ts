/* SPDX-License-Identifier: AGPL-3.0-only */
import type { IconName } from '../globalSearchConfig';

export type NavItemDef = { to: string; label: string; icon: IconName };
export type RawNavItemDef = { to: string; labelKey: string; icon: IconName };
export type AdminSection = { key: string; label: string; icon: IconName; items: NavItemDef[] };
export type RawAdminSection = { key: string; labelKey: string; icon: IconName; items: RawNavItemDef[] };
export type AgentNavSection = { key: string; label: string | null; items: NavItemDef[] };
export type RawAgentNavSection = { key: string; labelKey: string | null; items: RawNavItemDef[] };

export const agentNavSections: RawAgentNavSection[] = [
  {
    key: 'home',
    labelKey: null,
    items: [
      { to: '/', labelKey: 'agent.dashboard', icon: 'home' },
    ],
  },
  {
    key: 'myWork',
    labelKey: 'agentSections.myWork',
    items: [
      { to: '/my-todo', labelKey: 'agent.myTodo', icon: 'check' },
      { to: '/workbench', labelKey: 'agent.workbench', icon: 'workbench' },
      { to: '/my-groups', labelKey: 'agent.myGroups', icon: 'users' },
    ],
  },
  {
    key: 'operations',
    labelKey: 'agentSections.operations',
    items: [
      { to: '/incidents', labelKey: 'agent.incidents', icon: 'incident' },
      { to: '/major-incidents', labelKey: 'agent.majorIncidents', icon: 'major_incident' },
      { to: '/alerts', labelKey: 'agent.alerts', icon: 'alert' },
      { to: '/on-call', labelKey: 'agent.onCall', icon: 'phone' },
      { to: '/service-health', labelKey: 'agent.serviceHealth', icon: 'status' },
    ],
  },
  { 
    key: 'serviceCatalog',
    labelKey: 'agentSections.serviceCatalog',
    items: [
      { to: '/catalog', labelKey: 'agent.catalog', icon: 'catalog' },
      { to: '/requests', labelKey: 'agent.requests', icon: 'request' },
      { to: '/request-tasks', labelKey: 'agent.requestTasks', icon: 'request_tasks' },
    ],
  },
  {
    key: 'knowledge',
    labelKey: 'agentSections.knowledge',
    items: [
      { to: '/knowledge', labelKey: 'agent.knowledge', icon: 'knowledge' },
      { to: '/known-errors', labelKey: 'agent.knownErrors', icon: 'known_errors' },
      { to: '/improvements', labelKey: 'agent.improvements', icon: 'improvements' },
    ],
  },
  {
    key: 'changeAndProblem',
    labelKey: 'agentSections.changeAndProblem',
    items: [
      { to: '/changes', labelKey: 'agent.changes', icon: 'change' },
      { to: '/change-tasks', labelKey: 'agent.changeTasks', icon: 'change_tasks' },
      { to: '/changes/calendar', labelKey: 'agent.changeCalendar', icon: 'change_calendar' },
      { to: '/releases', labelKey: 'agent.releases', icon: 'releases' },
      { to: '/problems', labelKey: 'agent.problems', icon: 'problem' },
    ],
  },
  {
    key: 'assetsAndCmdb',
    labelKey: 'agentSections.assetsAndCmdb',
    items: [
      { to: '/assets', labelKey: 'agent.assets', icon: 'assets' },
      { to: '/contracts', labelKey: 'agent.contracts', icon: 'assets' },
      { to: '/licenses', labelKey: 'agent.licenses', icon: 'assets' },
      { to: '/cmdb', labelKey: 'agent.cmdb', icon: 'ci' },
    ],
  },
  {
    key: 'reports',
    labelKey: 'agentSections.reports',
    items: [
      { to: '/reports', labelKey: 'agent.reports', icon: 'reports' },
    ],
  },
];

export const agentNav: RawNavItemDef[] = agentNavSections.flatMap((section) => section.items);

export function isWorkflowEditorPath(pathname: string): boolean {
  return pathname === '/admin/workflows/editor' || pathname.startsWith('/admin/workflows/editor/')
    || pathname === '/admin/workflows/designer' || pathname.startsWith('/admin/workflows/designer/');
}

export function isWorkflowExecutionDetailPath(pathname: string): boolean {
  return /^\/admin\/workflows\/[^/]+\/[^/]+$/.test(pathname);
}

function navDestinations(): string[] {
  return [
    ...agentNav.map((item) => item.to),
    ...adminSections.flatMap((section) => section.items.map((item) => item.to)),
  ];
}

function pathMatchesNavItem(itemTo: string, pathname: string): boolean {
  if (itemTo === '/') return pathname === '/';
  return pathname === itemTo || pathname.startsWith(`${itemTo}/`);
}

function hasMoreSpecificNavMatch(itemTo: string, pathname: string): boolean {
  return navDestinations().some((other) => (
    other !== itemTo
    && other.startsWith(`${itemTo}/`)
    && pathMatchesNavItem(other, pathname)
  ));
}

export function isNavItemActive(itemTo: string, pathname: string | undefined, fallbackIsActive: boolean): boolean {
  if (!pathname) return fallbackIsActive;
  if (itemTo === '/admin/workflows') {
    return pathname === '/admin/workflows' || isWorkflowExecutionDetailPath(pathname);
  }
  if (itemTo === '/admin/workflows/editor') {
    return isWorkflowEditorPath(pathname);
  }
  if (itemTo === '/contracts') {
    return pathname === '/contracts' || pathname.startsWith('/contracts/') || pathname.startsWith('/suppliers/');
  }
  if (fallbackIsActive && hasMoreSpecificNavMatch(itemTo, pathname)) return false;
  return fallbackIsActive;
}

export function useFullWidthContent(pathname: string): boolean {
  if (isWorkflowEditorPath(pathname)) return true;
  if (isIncidentDetailPath(pathname)) return true;
  if (pathname === '/admin/catalog-tasks' || pathname.startsWith('/admin/catalog-tasks/')) return true;
  if (pathname === '/admin/data-sources' || pathname.startsWith('/admin/data-sources/')) return true;
  if (pathname === '/admin/data-management' || pathname.startsWith('/admin/data-management/')) return true;
  const fullWidthPaths = new Set([
    '/my-todo',
    '/workbench',
    '/service-health',
    '/my-groups',
    '/incidents',
    '/alerts',
    '/on-call',
    '/major-incidents',
    '/requests',
    '/request-tasks',
    '/changes',
    '/change-tasks',
    '/improvements',
    '/assets',
    '/releases',
    '/problems',
    '/known-errors',
    '/cmdb',
    '/admin/workflows',
    '/admin/service-items',
  ]);
  return fullWidthPaths.has(pathname);
}

/** Agent incident record, not the list (`/incidents`) or the create form (`/incidents/new`). */
export function isIncidentDetailPath(pathname: string): boolean {
  return /^\/incidents\/(?!new$)[^/]+$/.test(pathname);
}

/** Pages that should fill the main content pane instead of scrolling the whole page. */
export function useFillHeightContent(pathname: string): boolean {
  return isWorkflowEditorPath(pathname) || pathname === '/workbench';
}

export const adminSections: RawAdminSection[] = [
  {
    key: 'org',
    labelKey: 'adminSections.organization',
    icon: 'department',
    items: [
      { to: '/admin/users', labelKey: 'admin.users', icon: 'users' },
      { to: '/admin/departments', labelKey: 'admin.departments', icon: 'department' },
      { to: '/admin/cost-centers', labelKey: 'admin.costCenters', icon: 'cost_center' },
      { to: '/admin/companies', labelKey: 'admin.companies', icon: 'company' },
      { to: '/admin/locations', labelKey: 'admin.locations', icon: 'location' },
      { to: '/admin/roles', labelKey: 'admin.roles', icon: 'roles' },
      { to: '/admin/assignment-groups', labelKey: 'admin.assignmentGroups', icon: 'users_plus' },
    ],
  },
  {
    key: 'catalog',
    labelKey: 'adminSections.serviceCatalog',
    icon: 'catalog',
    items: [
      { to: '/admin/services', labelKey: 'admin.services', icon: 'services' },
      { to: '/admin/categories', labelKey: 'admin.categories', icon: 'catalog' },
      { to: '/admin/service-items', labelKey: 'admin.serviceItems', icon: 'service_item' },
      { to: '/admin/fulfillment-models', labelKey: 'admin.fulfillmentModels', icon: 'service_item' },
      { to: '/admin/catalog-tasks', labelKey: 'admin.catalogTasks', icon: 'request_tasks' },
    ],
  },
  {
    key: 'operationsAndSla',
    labelKey: 'adminSections.operationsAndSla',
    icon: 'incident',
    items: [
      { to: '/admin/incident-classification', labelKey: 'admin.incidentClassification', icon: 'incident' },
      { to: '/admin/incident-operations', labelKey: 'admin.incidentOperations', icon: 'incident' },
      { to: '/admin/alert-definitions', labelKey: 'admin.alertDefinitions', icon: 'notifications' },
      { to: '/admin/custom-fields', labelKey: 'admin.customFields', icon: 'settings' },
      { to: '/admin/checklists', labelKey: 'admin.checklists', icon: 'checklist' },
      { to: '/admin/sla-config', labelKey: 'admin.slaConfiguration', icon: 'sla' },
      { to: '/admin/business-calendars', labelKey: 'admin.businessCalendars', icon: 'sla' },
    ],
  },
  {
    key: 'automationAndcommunications',
    labelKey: 'adminSections.automationAndcommunications',
    icon: 'automation',
    items: [
      { to: '/admin/processes', labelKey: 'admin.processes', icon: 'processes' },
      { to: '/admin/notification-config', labelKey: 'admin.notificationWorkflows', icon: 'notifications' },
      { to: '/admin/inbound-email', labelKey: 'admin.inboundEmail', icon: 'mailbox_incoming' },
      { to: '/admin/email-templates', labelKey: 'admin.emailTemplates', icon: 'mailbox' },
      { to: '/admin/notification-deliveries', labelKey: 'admin.notificationDeliveries', icon: 'notification_deliveries' },
      { to: '/admin/workflows', labelKey: 'admin.workflows', icon: 'workflow' },
      { to: '/admin/workflows/editor', labelKey: 'admin.workflowEditor', icon: 'workflow' },
    ],
  },
  {
    key: 'changeKnowledge',
    labelKey: 'adminSections.changeAndKnowledge',
    icon: 'change',
    items: [
      { to: '/admin/change-management', labelKey: 'admin.changeManagement', icon: 'change' },
      { to: '/admin/knowledge-workflows', labelKey: 'admin.knowledgeWorkflows', icon: 'knowledge' },
    ],
  },
  {
    key: 'cmdb',
    labelKey: 'adminSections.cmdb',
    icon: 'ci',
    items: [
      { to: '/admin/ci-classes', labelKey: 'admin.ciClasses', icon: 'classes' },
    ],
  },
  {
    key: 'data',
    labelKey: 'adminSections.dataIntegration',
    icon: 'data_sources',
    items: [
      { to: '/admin/data-sources', labelKey: 'admin.dataSources', icon: 'data_sources' },
      { to: '/admin/credentials', labelKey: 'admin.credentials', icon: 'credentials' },
      { to: '/admin/config-packages', labelKey: 'admin.configPackages', icon: 'config_packages' },
      { to: '/admin/migrations/servicenow', labelKey: 'admin.serviceNowMigration', icon: 'import' },
      { to: '/admin/import', labelKey: 'admin.importData', icon: 'import' },
      { to: '/admin/data-management', labelKey: 'admin.dataManagement', icon: 'data_sources' },
    ],
  },
  {
    key: 'system',
    labelKey: 'adminSections.system',
    icon: 'settings',
    items: [
      { to: '/admin/system-status', labelKey: 'admin.status', icon: 'status' },
      { to: '/admin/theming', labelKey: 'admin.theming', icon: 'theme' },
      { to: '/admin/ai-settings', labelKey: 'admin.aiSettings', icon: 'settings_ai' },
      { to: '/admin/ldap', labelKey: 'admin.ldapSettings', icon: 'settings' },
    ],
  },
];
