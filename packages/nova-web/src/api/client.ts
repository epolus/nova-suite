/* SPDX-License-Identifier: AGPL-3.0-only */

export * from './types';

export { settings } from './domains/settings';
export { auth } from './domains/auth';
export type { LdapAdminConfig, LoginResult } from './domains/auth';
export { catalog } from './domains/catalog';
export { requests } from './domains/requests';
export { incidents } from './domains/incidents';
export { workbench } from './domains/workbench';
export { serviceHealth } from './domains/serviceHealth';
export type { ServiceHealthDetail, ServiceHealthItem, ServiceHealthState } from './domains/serviceHealth';
export type { WorkbenchBucket, WorkbenchQueueItem, WorkbenchRecordKind, WorkbenchResolvedRecord } from './domains/workbench';
export { majorIncidents } from './domains/majorIncidents';
export { problems } from './domains/problems';
export { changes } from './domains/changes';
export { assets } from './domains/assets';
export { itam } from './domains/itam';
export { releases } from './domains/releases';
export { improvements } from './domains/improvements';
export { alerts } from './domains/alerts';
export type { ImprovementSource } from './domains/improvements';
export { reports } from './domains/reports';
export { admin } from './domains/admin';
export { migrations } from './domains/migrations';
export { cmdb } from './domains/cmdb';
export { knowledge } from './domains/knowledge';
export { notifications } from './domains/notifications';
export { search } from './domains/search';
export { approvals } from './domains/approvals';
export { todo } from './domains/todo';
export type { TodoSummary } from './domains/todo';
export { temporal } from './domains/temporal';
export { importer } from './domains/importer';
export { dataManagement } from './domains/dataManagement';
export { attachments } from './domains/attachments';
export { credentials } from './domains/credentials';
export { dataSources } from './domains/dataSources';
export { ai } from './domains/ai';
export { cart } from './domains/cart';
export { dashboards } from './domains/dashboards';
export { analytics } from './domains/analytics';
export { customFields } from './domains/customFields';
export { recordLinks } from './domains/recordLinks';
export { inboundEmail } from './domains/inboundEmail';
export { emailTemplates, emailSignatures } from './domains/emailTemplates';
export { workLogs } from './domains/workLogs';
export { csat } from './domains/csat';
export type { CsatPublicView, CsatIncidentView } from './domains/csat';
export { checklists } from './domains/checklists';
export type {
  ChecklistEntityType,
  ChecklistInstance,
  ChecklistInstanceItem,
  ChecklistTemplate,
  ChecklistTemplatePayload,
} from './domains/checklists';
export { rota } from './domains/rota';
export type { RotaShift, OnCallCovering, RotaBusinessCalendar } from './domains/rota';
