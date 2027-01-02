/* SPDX-License-Identifier: AGPL-3.0-only */
// ─── OpenAPI path registration (Zod → OpenAPI) ───
// Add new operations here when you add routes so /docs stays aligned with validateBody/validateQuery schemas.

import { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import { z } from 'zod';
import {
  addJournalEntrySchema,
  approveRequestSchema,
  configPackageApplySchema,
  createCategorySchema,
  updateCategorySchema,
  createCIClassSchema,
  createCIRelationshipSchema,
  createCISchema,
  createIncidentSchema,
  createRequestSchema,
  createServiceItemSchema,
  loginSchema,
  paginationSchema,
  registerSchema,
  serviceNowApplySchema,
  serviceNowConnectionSchema,
  serviceNowCreateRunSchema,
  updateCIClassSchema,
  updateCISchema,
  updateIncidentSchema,
  uuidSchema,
} from '../domain/schemas';
import { registerAuthExtras } from './paths/authExtras';
import { registerCoreGaps } from './paths/coreGaps';
import { registerProblemPaths } from './paths/problems';
import { registerChangePaths } from './paths/changes';
import { registerAssetPaths } from './paths/assets';
import { registerItamPaths } from './paths/itam';
import { registerAlertPaths } from './paths/alerts';
import { registerMajorIncidentPaths } from './paths/majorIncidents';
import { registerTemporalPaths } from './paths/temporal';
import { registerReleasePaths } from './paths/releases';
import { registerImprovementPaths } from './paths/improvements';
import { registerNotificationPaths } from './paths/notifications';
import { registerSearchAndApprovalPaths } from './paths/searchApprovals';
import { registerSettingsPaths } from './paths/settings';
import { registerAttachmentPaths } from './paths/attachments';
import { registerWorkLogPaths } from './paths/workLogs';
import { registerKnowledgePaths } from './paths/knowledge';
import { registerInboundEmailPaths } from './paths/inboundEmail';
import { registerCredentialPaths } from './paths/credentials';
import { registerDatasourcePaths } from './paths/datasources';
import { registerDataManagementPaths } from './paths/dataManagement';
import { registerImportPaths } from './paths/import';
import { registerRotaPaths } from './paths/rota';
import { registerChecklistPaths } from './paths/checklists';
import { registerCartPaths } from './paths/cart';
import { registerDashboardPaths } from './paths/dashboards';
import { registerCsatPaths } from './paths/csat';
import { registerRecordLinkPaths } from './paths/recordLinks';
import { registerCustomFieldPaths } from './paths/customFields';
import { registerAiPaths } from './paths/ai';
import { registerAnalyticsPaths } from './paths/analytics';
import { registerReportPaths } from './paths/reports';
import { registerEmailTemplatePaths } from './paths/emailTemplates';
import { registerWebhookPaths } from './paths/webhooks';
import { registerAdminPaths } from './paths/admin';
import { registerWorkbenchPaths } from './paths/workbench';
import { registerServiceHealthPaths } from './paths/serviceHealth';
import { registerTodoPaths } from './paths/todo';

const uuidParam = z.object({ id: uuidSchema });

const catalogItemsQuerySchema = z
  .object({
    category_id: uuidSchema.optional(),
    include_inactive: z.enum(['true']).optional(),
  })
  .loose();

const incidentListQuerySchema = paginationSchema.merge(
  z
    .object({
      status: z.string().optional(),
      assigned_to: uuidSchema.optional(),
      priority: z.coerce.number().int().optional(),
      sla_breached: z.enum(['true', 'false']).optional(),
      sla_state: z.enum(['breached', 'at_risk', 'on_track', 'paused', 'none']).optional(),
      assigned_to_me: z.enum(['true', 'false']).optional(),
      my_groups: z.enum(['true', 'false']).optional(),
      unassigned: z.enum(['true', 'false']).optional(),
    })
    .partial(),
);

const cmdbItemsQuerySchema = paginationSchema.merge(
  z
    .object({
      class_id: uuidSchema.optional(),
      class: z.string().optional(),
      include_descendants: z.enum(['true', 'false']).optional(),
      managed_by: z.string().optional(),
      assigned_to: z.string().optional(),
      status: z.string().optional(),
      environment: z.string().optional(),
      search: z.string().optional(),
      context: z.enum(['picker']).optional(),
    })
    .partial(),
);

const cmdbItemsNavQuerySchema = z
  .object({
    current: uuidSchema.optional(),
    class_id: uuidSchema.optional(),
    status: z.string().optional(),
    environment: z.string().optional(),
    search: z.string().optional(),
  })
  .loose();

const cmdbImpactQuerySchema = z.object({
  depth: z.coerce.number().int().min(1).max(50).default(5).optional(),
});

const configPackageRunsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

export function registerApiPaths(registry: OpenAPIRegistry): void {
  registry.registerPath({
    method: 'post',
    path: '/auth/login',
    tags: ['Auth'],
    summary: 'Login',
    description:
      'Authenticate with email and password. Starts a server-side session and sets the httpOnly `nova_session` '
      + 'cookie to the session id (used by the web app). The access token is returned in the body for API clients '
      + 'to send as `Authorization: Bearer`; it is not stored in the cookie.',
    security: [],
    request: {
      body: {
        content: { 'application/json': { schema: loginSchema } },
        required: true,
      },
    },
    responses: {
      200: { description: 'JWT token, expiry + user info' },
      401: { description: 'Invalid credentials' },
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/auth/logout',
    tags: ['Auth'],
    summary: 'Logout',
    description: 'Revokes the current session (cookie or Bearer token) and clears the session cookie.',
    security: [],
    responses: {
      204: { description: 'Logged out' },
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/auth/register',
    tags: ['Auth'],
    summary: 'Register user (admin only)',
    request: {
      body: {
        content: { 'application/json': { schema: registerSchema } },
        required: true,
      },
    },
    responses: {
      201: { description: 'User created' },
      409: { description: 'Email already exists' },
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/auth/me',
    tags: ['Auth'],
    summary: 'Get current user (null when anonymous)',
    responses: { 200: { description: 'Current user info, or { user: null } when not signed in' } },
  });

  registry.registerPath({
    method: 'get',
    path: '/catalog/categories',
    tags: ['Catalog'],
    summary: 'List service categories',
    responses: { 200: { description: 'Array of categories' } },
  });

  registry.registerPath({
    method: 'post',
    path: '/catalog/categories',
    tags: ['Catalog'],
    summary: 'Create category (admin)',
    request: {
      body: {
        content: { 'application/json': { schema: createCategorySchema } },
        required: true,
      },
    },
    responses: { 201: { description: 'Category created' } },
  });

  registry.registerPath({
    method: 'patch',
    path: '/catalog/categories/{id}',
    tags: ['Catalog'],
    summary: 'Update category (admin)',
    request: {
      params: z.object({ id: z.string().uuid() }),
      body: {
        content: { 'application/json': { schema: updateCategorySchema } },
        required: true,
      },
    },
    responses: { 200: { description: 'Category updated' } },
  });

  registry.registerPath({
    method: 'get',
    path: '/catalog/items',
    tags: ['Catalog'],
    summary: 'List service items',
    request: { query: catalogItemsQuerySchema },
    responses: { 200: { description: 'Array of service items' } },
  });

  registry.registerPath({
    method: 'get',
    path: '/catalog/items/{id}',
    tags: ['Catalog'],
    summary: 'Get service item by id',
    request: { params: uuidParam },
    responses: { 200: { description: 'Service item' }, 404: { description: 'Not found' } },
  });

  registry.registerPath({
    method: 'post',
    path: '/catalog/items',
    tags: ['Catalog'],
    summary: 'Create service item (admin)',
    request: {
      body: {
        content: { 'application/json': { schema: createServiceItemSchema } },
        required: true,
      },
    },
    responses: { 201: { description: 'Item created' } },
  });

  registry.registerPath({
    method: 'get',
    path: '/requests',
    tags: ['Requests'],
    summary: 'List requests',
    request: { query: paginationSchema },
    responses: { 200: { description: 'Paginated requests' } },
  });

  registry.registerPath({
    method: 'post',
    path: '/requests',
    tags: ['Requests'],
    summary: 'Submit a service request',
    request: {
      body: {
        content: { 'application/json': { schema: createRequestSchema } },
        required: true,
      },
    },
    responses: { 201: { description: 'Request created' } },
  });

  registry.registerPath({
    method: 'get',
    path: '/requests/{id}',
    tags: ['Requests'],
    summary: 'Get request details',
    request: { params: uuidParam },
    responses: { 200: { description: 'Request details' } },
  });

  registry.registerPath({
    method: 'post',
    path: '/requests/{id}/approve',
    tags: ['Requests'],
    summary: 'Approve or reject a request',
    request: {
      params: uuidParam,
      body: {
        content: { 'application/json': { schema: approveRequestSchema } },
        required: true,
      },
    },
    responses: { 200: { description: 'Request approved/rejected' } },
  });

  registry.registerPath({
    method: 'get',
    path: '/incidents',
    tags: ['Incidents'],
    summary: 'List incidents',
    request: { query: incidentListQuerySchema },
    responses: { 200: { description: 'Paginated incidents' } },
  });

  registry.registerPath({
    method: 'post',
    path: '/incidents',
    tags: ['Incidents'],
    summary: 'Create an incident',
    request: {
      body: {
        content: { 'application/json': { schema: createIncidentSchema } },
        required: true,
      },
    },
    responses: { 201: { description: 'Incident created' } },
  });

  registry.registerPath({
    method: 'get',
    path: '/incidents/{id}',
    tags: ['Incidents'],
    summary: 'Get incident details',
    request: { params: uuidParam },
    responses: { 200: { description: 'Incident details' } },
  });

  registry.registerPath({
    method: 'patch',
    path: '/incidents/{id}',
    tags: ['Incidents'],
    summary: 'Update an incident',
    request: {
      params: uuidParam,
      body: {
        content: { 'application/json': { schema: updateIncidentSchema } },
        required: true,
      },
    },
    responses: { 200: { description: 'Incident updated' } },
  });

  registry.registerPath({
    method: 'get',
    path: '/incidents/{id}/journal',
    tags: ['Incidents'],
    summary: 'Get incident journal entries',
    request: { params: uuidParam },
    responses: { 200: { description: 'Journal entries' } },
  });

  registry.registerPath({
    method: 'post',
    path: '/incidents/{id}/journal',
    tags: ['Incidents'],
    summary: 'Add a journal entry',
    request: {
      params: uuidParam,
      body: {
        content: { 'application/json': { schema: addJournalEntrySchema } },
        required: true,
      },
    },
    responses: { 201: { description: 'Entry added' } },
  });

  registry.registerPath({
    method: 'get',
    path: '/cmdb/classes',
    tags: ['CMDB'],
    summary: 'List CI classes',
    responses: { 200: { description: 'Array of CI classes' } },
  });

  registry.registerPath({
    method: 'post',
    path: '/cmdb/classes',
    tags: ['CMDB'],
    summary: 'Create a CI class (admin)',
    request: {
      body: {
        content: { 'application/json': { schema: createCIClassSchema } },
        required: true,
      },
    },
    responses: { 201: { description: 'Class created' } },
  });

  registry.registerPath({
    method: 'put',
    path: '/cmdb/classes/{id}',
    tags: ['CMDB'],
    summary: 'Update a CI class',
    request: {
      params: uuidParam,
      body: {
        content: { 'application/json': { schema: updateCIClassSchema } },
        required: true,
      },
    },
    responses: { 200: { description: 'Class updated' } },
  });

  registry.registerPath({
    method: 'delete',
    path: '/cmdb/classes/{id}',
    tags: ['CMDB'],
    summary: 'Delete a CI class',
    request: { params: uuidParam },
    responses: { 204: { description: 'Class deleted' } },
  });

  registry.registerPath({
    method: 'get',
    path: '/cmdb/items',
    tags: ['CMDB'],
    summary: 'List configuration items',
    request: { query: cmdbItemsQuerySchema },
    responses: { 200: { description: 'Paginated CIs' } },
  });

  registry.registerPath({
    method: 'get',
    path: '/cmdb/items/nav',
    tags: ['CMDB'],
    summary: 'CI list prev/next navigation',
    request: { query: cmdbItemsNavQuerySchema },
    responses: { 200: { description: 'Adjacent CI ids' } },
  });

  registry.registerPath({
    method: 'post',
    path: '/cmdb/items',
    tags: ['CMDB'],
    summary: 'Create a configuration item',
    request: {
      body: {
        content: { 'application/json': { schema: createCISchema } },
        required: true,
      },
    },
    responses: { 201: { description: 'CI created' } },
  });

  registry.registerPath({
    method: 'get',
    path: '/cmdb/items/{id}',
    tags: ['CMDB'],
    summary: 'Get CI details with relationships',
    request: { params: uuidParam },
    responses: { 200: { description: 'CI details' } },
  });

  registry.registerPath({
    method: 'patch',
    path: '/cmdb/items/{id}',
    tags: ['CMDB'],
    summary: 'Update a configuration item',
    request: {
      params: uuidParam,
      body: {
        content: { 'application/json': { schema: updateCISchema } },
        required: true,
      },
    },
    responses: { 200: { description: 'CI updated' } },
  });

  registry.registerPath({
    method: 'get',
    path: '/cmdb/items/{id}/history',
    tags: ['CMDB'],
    summary: 'Get CI audit history',
    request: { params: uuidParam },
    responses: { 200: { description: 'Audit trail' } },
  });

  registry.registerPath({
    method: 'get',
    path: '/cmdb/items/{id}/impact',
    tags: ['CMDB'],
    summary: 'Impact analysis (blast radius)',
    request: {
      params: uuidParam,
      query: cmdbImpactQuerySchema,
    },
    responses: { 200: { description: 'Impacted CIs' } },
  });

  registry.registerPath({
    method: 'get',
    path: '/cmdb/work-overlay',
    tags: ['CMDB'],
    summary: 'Open incidents and changes for a set of CIs',
    request: {
      query: z.object({ ci_ids: z.string() }),
    },
    responses: { 200: { description: 'Per-CI open work overlay' } },
  });

  registry.registerPath({
    method: 'get',
    path: '/cmdb/relationships',
    tags: ['CMDB'],
    summary: 'List all CI relationships',
    responses: { 200: { description: 'Array of relationships' } },
  });

  registry.registerPath({
    method: 'post',
    path: '/cmdb/relationships',
    tags: ['CMDB'],
    summary: 'Create a CI relationship',
    request: {
      body: {
        content: { 'application/json': { schema: createCIRelationshipSchema } },
        required: true,
      },
    },
    responses: { 201: { description: 'Relationship created' } },
  });

  registry.registerPath({
    method: 'delete',
    path: '/cmdb/relationships/{id}',
    tags: ['CMDB'],
    summary: 'Delete a CI relationship',
    request: { params: uuidParam },
    responses: { 200: { description: 'Relationship deleted' } },
  });

  const exportItemParams = z.object({ id: uuidSchema });
  const exportRuleParams = z.object({ id: uuidSchema });

  registry.registerPath({
    method: 'get',
    path: '/admin/config-packages/export/catalog/items/{id}',
    tags: ['Config packages'],
    summary: 'Export a single catalog service item as a bundle fragment',
    request: { params: exportItemParams },
    responses: { 200: { description: 'Configuration package JSON' } },
  });

  registry.registerPath({
    method: 'get',
    path: '/admin/config-packages/export/catalog',
    tags: ['Config packages'],
    summary: 'Export full catalog as a configuration package',
    responses: { 200: { description: 'Configuration package JSON' } },
  });

  registry.registerPath({
    method: 'get',
    path: '/admin/config-packages/export/notifications/rules/{id}',
    tags: ['Config packages'],
    summary: 'Export one notification rule as a bundle fragment',
    request: { params: exportRuleParams },
    responses: { 200: { description: 'Configuration package JSON' } },
  });

  registry.registerPath({
    method: 'get',
    path: '/admin/config-packages/export/notifications',
    tags: ['Config packages'],
    summary: 'Export all notification rules as a configuration package',
    responses: { 200: { description: 'Configuration package JSON' } },
  });

  registry.registerPath({
    method: 'get',
    path: '/admin/config-packages/export/data-sources/sources/{id}',
    tags: ['Config packages'],
    summary: 'Export one data source as a bundle fragment',
    request: { params: exportRuleParams },
    responses: { 200: { description: 'Configuration package JSON' } },
  });

  registry.registerPath({
    method: 'get',
    path: '/admin/config-packages/export/data-sources',
    tags: ['Config packages'],
    summary: 'Export all data sources as a configuration package',
    responses: { 200: { description: 'Configuration package JSON' } },
  });

  registry.registerPath({
    method: 'post',
    path: '/admin/config-packages/validate',
    tags: ['Config packages'],
    summary: 'Validate a configuration package (dry run)',
    request: {
      body: {
        content: { 'application/json': { schema: configPackageApplySchema } },
        required: true,
      },
    },
    responses: { 200: { description: 'Validation report' } },
  });

  registry.registerPath({
    method: 'post',
    path: '/admin/config-packages/apply',
    tags: ['Config packages'],
    summary: 'Apply a configuration package',
    request: {
      body: {
        content: { 'application/json': { schema: configPackageApplySchema } },
        required: true,
      },
    },
    responses: { 200: { description: 'Apply result' }, 400: { description: 'Validation failed' } },
  });

  registry.registerPath({
    method: 'get',
    path: '/admin/config-packages/runs',
    tags: ['Config packages'],
    summary: 'List recent config package deployment runs',
    request: { query: configPackageRunsQuerySchema },
    responses: { 200: { description: 'Run history' } },
  });

  const snBase = '/admin/migrations/servicenow';
  const jsonBody = (schema: z.ZodType) => ({
    body: { content: { 'application/json': { schema } }, required: true },
  });
  const snPath = (
    method: 'get' | 'post',
    subpath: string,
    summary: string,
    responses: Record<number, { description: string }>,
    request?: { params?: typeof uuidParam; body?: ReturnType<typeof jsonBody>['body'] },
  ) => {
    registry.registerPath({
      method,
      path: `${snBase}${subpath}`,
      tags: ['ServiceNow migration'],
      summary,
      ...(request ? { request } : {}),
      responses,
    });
  };
  snPath('post', '/test-connection', 'Probe a ServiceNow instance with a vault credential (read-only)', {
    200: { description: 'Table access, flow storage and value encoding' },
  }, jsonBody(serviceNowConnectionSchema));
  snPath('post', '/catalogs/browse', 'List catalogs, categories and catalog items for selection (credential in body, not query)', {
    200: { description: 'Catalog structure' },
  }, jsonBody(serviceNowConnectionSchema));
  snPath('post', '/runs', 'Start an extract + transform run (preview only, nothing is applied)', {
    202: { description: 'Run queued' },
    409: { description: 'Another run is in progress' },
  }, jsonBody(serviceNowCreateRunSchema));
  snPath('get', '/runs', 'List recent migration runs', { 200: { description: 'Run summaries' } });
  snPath('get', '/runs/{id}', 'Get run status, progress and migration report', {
    200: { description: 'Run' },
    404: { description: 'Not found' },
  }, { params: uuidParam });
  snPath('get', '/runs/{id}/package', 'Get the generated configuration package', {
    200: { description: 'nova.config-package' },
    409: { description: 'Not ready' },
  }, { params: uuidParam });
  snPath('post', '/runs/{id}/apply', 'Apply selected items from the generated package', {
    200: { description: 'Apply result' },
    400: { description: 'Validation failed' },
  }, { params: uuidParam, ...jsonBody(serviceNowApplySchema) });

  registerAuthExtras(registry);
  registerCoreGaps(registry);
  registerProblemPaths(registry);
  registerChangePaths(registry);
  registerAssetPaths(registry);
  registerItamPaths(registry);
  registerAlertPaths(registry);
  registerMajorIncidentPaths(registry);
  registerTemporalPaths(registry);
  registerReleasePaths(registry);
  registerImprovementPaths(registry);
  registerNotificationPaths(registry);
  registerSearchAndApprovalPaths(registry);
  registerSettingsPaths(registry);
  registerAttachmentPaths(registry);
  registerWorkLogPaths(registry);
  registerKnowledgePaths(registry);
  registerInboundEmailPaths(registry);
  registerCredentialPaths(registry);
  registerDatasourcePaths(registry);
  registerDataManagementPaths(registry);
  registerImportPaths(registry);
  registerRotaPaths(registry);
  registerChecklistPaths(registry);
  registerCartPaths(registry);
  registerDashboardPaths(registry);
  registerCsatPaths(registry);
  registerRecordLinkPaths(registry);
  registerCustomFieldPaths(registry);
  registerAiPaths(registry);
  registerAnalyticsPaths(registry);
  registerReportPaths(registry);
  registerEmailTemplatePaths(registry);
  registerWebhookPaths(registry);
  registerAdminPaths(registry);
  registerWorkbenchPaths(registry);
  registerServiceHealthPaths(registry);
  registerTodoPaths(registry);
}
