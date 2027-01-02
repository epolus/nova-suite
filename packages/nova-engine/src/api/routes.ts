/* SPDX-License-Identifier: AGPL-3.0-only */
// ─── Nova Suite – API Router ───
// Mounts all sub-routers under /api

import { Router } from 'express';
import authRoutes from './auth/routes';
import ssoRoutes from './auth/sso';
import mfaRoutes from './auth/mfa-routes';
import ldapAdminRoutes from './auth/ldap-admin';
import adminRoutes from './admin/routes';
import customFieldRoutes from './custom-fields/routes';
import recordLinkRoutes from './record-links/routes';
import catalogRoutes from './catalog/routes';
import requestRoutes from './requests/routes';
import incidentRoutes from './incidents/routes';
import cmdbRoutes from './cmdb/routes';
import temporalRoutes from './temporal/routes';
import importRoutes from './import/routes';
import attachmentRoutes from './attachments/routes';
import settingsRoutes from './settings/routes';
import platformRoutes from './platform/routes';
import datasourceRoutes from './datasources/routes';
import knowledgeRoutes from './knowledge/routes';
import problemRoutes from './problems/routes';
import changeRoutes from './changes/routes';
import notificationRoutes from './notifications/routes';
import searchRoutes from './search/routes';
import approvalRoutes from './approvals/routes';
import cartRoutes from './cart/routes';
import dashboardsRoutes from './dashboards/routes';
import credentialsRoutes from './credentials/routes';
import assetRoutes from './assets/routes';
import itamRoutes from './itam/routes';
import releaseRoutes from './releases/routes';
import improvementRoutes from './improvements/routes';
import reportRoutes from './reports/routes';
import configPackageRoutes from './config-packages/routes';
import serviceNowMigrationRoutes from './migrations/servicenow/routes';
import majorIncidentRoutes from './major-incidents/routes';
import aiRoutes from './ai/routes';
import analyticsRoutes from './analytics/routes';
import inboundWebhookRoutes from './webhooks/inbound';
import alertRoutes from './alerts/routes';
import internalEventRoutes from './internal/events';
import internalReportRoutes from './internal/reports';
import dataManagementRoutes from './data-management/routes';
import {
  inboundEmailInternalRoutes,
  inboundEmailMailboxesRoutes,
  inboundEmailRulesRoutes,
} from './inbound-email/routes';
import {
  emailSignatureRoutes,
  emailTemplatesAdminRoutes,
  emailTemplatesAgentRoutes,
} from './email-templates/routes';
import workLogRoutes from './work-logs/routes';
import workbenchRoutes from './workbench/routes';
import serviceHealthRoutes from './service-health/routes';
import todoRoutes from './todo/routes';
import csatRoutes from './csat/routes';
import checklistRoutes, { checklistTemplatesAdminRoutes } from './checklists/routes';
import rotaRoutes from './rota/routes';

const router = Router();

router.use('/settings', settingsRoutes);
// SSO must be mounted before /auth: that router now authenticates remaining paths,
// and /auth is a prefix of /auth/sso.
router.use('/auth/sso', ssoRoutes);
router.use('/auth/mfa', mfaRoutes);
router.use('/auth', authRoutes);
router.use('/admin/ldap', ldapAdminRoutes);
router.use('/admin/config-packages', configPackageRoutes);
router.use('/admin/migrations/servicenow', serviceNowMigrationRoutes);
router.use('/admin/mailboxes', inboundEmailMailboxesRoutes);
router.use('/admin/inbound-email-rules', inboundEmailRulesRoutes);
router.use('/admin/email-templates', emailTemplatesAdminRoutes);
router.use('/admin/checklist-templates', checklistTemplatesAdminRoutes);
router.use('/admin', adminRoutes);
router.use('/email-templates', emailTemplatesAgentRoutes);
router.use('/email-signatures', emailSignatureRoutes);
router.use('/work-logs', workLogRoutes);
router.use('/csat', csatRoutes);
router.use('/checklists', checklistRoutes);
router.use('/rota', rotaRoutes);
router.use('/custom-fields', customFieldRoutes);
router.use('/record-links', recordLinkRoutes);
router.use('/catalog', catalogRoutes);
router.use('/requests', requestRoutes);
router.use('/incidents', incidentRoutes);
router.use('/workbench', workbenchRoutes);
router.use('/service-health', serviceHealthRoutes);
router.use('/todo', todoRoutes);
router.use('/major-incidents', majorIncidentRoutes);
router.use('/cmdb', cmdbRoutes);
router.use('/temporal', temporalRoutes);
router.use('/import', importRoutes);
router.use('/attachments', attachmentRoutes);
router.use('/datasources', datasourceRoutes);
router.use('/cart', cartRoutes);
router.use('/dashboards', dashboardsRoutes);
router.use('/knowledge', knowledgeRoutes);
router.use('/problems', problemRoutes);
router.use('/changes', changeRoutes);
router.use('/notifications', notificationRoutes);
router.use('/search', searchRoutes);
router.use('/approvals', approvalRoutes);
router.use('/credentials', credentialsRoutes);
router.use('/assets', assetRoutes);
router.use('/itam', itamRoutes);
router.use('/releases', releaseRoutes);
router.use('/improvements', improvementRoutes);
router.use('/reports', reportRoutes);
router.use('/analytics', analyticsRoutes);
router.use('/ai', aiRoutes);
router.use('/webhooks', inboundWebhookRoutes);
router.use('/alerts', alertRoutes);
router.use('/data-management', dataManagementRoutes);
router.use('/internal', inboundEmailInternalRoutes);
router.use('/internal', internalEventRoutes);
router.use('/internal', internalReportRoutes);
router.use('/platform', platformRoutes);

export default router;
