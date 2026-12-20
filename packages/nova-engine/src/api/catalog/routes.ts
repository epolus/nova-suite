/* SPDX-License-Identifier: AGPL-3.0-only */
// ─── Nova Suite – Service Catalog Routes ───
import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { db } from '../../data/db';
import { authenticate, requireRole, getRequestClient, setTenantRLS, releaseTenantClient } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { createCategorySchema, createServiceItemSchema, updateCategorySchema, updateServiceItemSchema } from '../../domain/schemas';
import { NotFound, BadRequest, AppError } from '../../middleware/errorHandler';
import { config } from '../../config';
import {
  assertUuidParam,
  resolveUploadPath,
  safeImageExtension,
  UnsafeUploadPathError,
} from '../../data/upload-path';
import {
  collectCredentialSlugsFromAutomationConfig,
  ensureCredentialSlugsExist,
  validateAndParseAutomationConfig,
} from './automation-config';
import { assertItemHasNoFulfillmentModel, assertServiceItemFulfillment } from './item-fulfillment';
import fulfillmentModelRoutes from './fulfillment-model-routes';
import { requireAutomationSharedKey } from '../../middleware/automation-key';
import {
  loadCategoryTranslations,
  loadItemTranslations,
  localizeCatalogCategories,
  localizeCatalogItems,
  normalizeCategoryTranslations,
  normalizeItemTranslations,
  replaceCategoryTranslations,
  replaceItemTranslations,
} from './localization';

const router = Router();
const SYSTEM_USER_ID = '00000000-0000-0000-0000-000000000000';

function verifyCallerTenantBinding(req: Request): string {
  const sharedKey = config.catalogAutomation.sharedKey?.trim();
  const claimedTenantId = String(req.headers['x-automation-tenant-id'] || '').trim();
  const claimedSig = String(req.headers['x-automation-tenant-sig'] || '').trim();
  if (!sharedKey || !claimedTenantId || !claimedSig) {
    throw new AppError(403, 'Missing signed automation tenant binding');
  }
  const expectedSig = crypto
    .createHmac('sha256', sharedKey)
    .update(claimedTenantId)
    .digest('hex');
  const a = Buffer.from(claimedSig, 'utf-8');
  const b = Buffer.from(expectedSig, 'utf-8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new AppError(403, 'Invalid automation tenant signature');
  }
  return claimedTenantId;
}

async function withAutomationTenantClient<T>(
  req: Request,
  requestId: string,
  fn: (client: Awaited<ReturnType<typeof db.getClient>>, tenantId: string) => Promise<T>,
): Promise<T> {
  const callerTenantId = verifyCallerTenantBinding(req);
  const client = await db.getClient();
  try {
    const tenantRes = await client.query<{ tenant_id: string | null }>(
      'SELECT lookup_request_tenant($1::uuid) AS tenant_id',
      [requestId],
    );
    const tenantId = tenantRes.rows[0]?.tenant_id;
    if (!tenantId || tenantId !== callerTenantId) throw NotFound('Request not found');
    await db.setTenantContext(client, tenantId, SYSTEM_USER_ID, 'system', { isSystemWorker: true });
    return await fn(client, tenantId);
  } finally {
    await db.releaseTenantClient(client);
  }
}

// ─── POST /api/catalog/automation/add-support-group-member ───
// Helper endpoint for demo catalog automation state machines.
router.post(
  '/automation/add-support-group-member',
  requireAutomationSharedKey,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = typeof req.body?.user_id === 'string' ? req.body.user_id.trim() : '';
      const groupIdRaw = typeof req.body?.group_id === 'string' ? req.body.group_id.trim() : '';
      const groupNameRaw = typeof req.body?.group_name === 'string' ? req.body.group_name.trim() : '';
      const requestId = typeof req.body?.request_id === 'string' ? req.body.request_id.trim() : '';
      if (!requestId) throw BadRequest('request_id is required');
      if (!userId) throw BadRequest('user_id is required');
      if (!groupIdRaw && !groupNameRaw) throw BadRequest('group_id or group_name is required');

      await withAutomationTenantClient(req, requestId, async (client, tenantId) => {
      const userResult = await client.query(
        `SELECT id, display_name
         FROM users
         WHERE id = $1
           AND tenant_id = $2`,
        [userId, tenantId],
      );
      if (userResult.rows.length === 0) throw NotFound('User not found');

      const groupResult = groupIdRaw
        ? await client.query(
          `SELECT id, name, manager_id
           FROM assignment_groups
           WHERE id = $1
             AND tenant_id = $2`,
          [groupIdRaw, tenantId],
        )
        : await client.query(
          `SELECT id, name, manager_id
           FROM assignment_groups
           WHERE tenant_id = $1
             AND lower(name) = lower($2)
           ORDER BY name
           LIMIT 1`,
          [tenantId, groupNameRaw],
        );
      if (groupResult.rows.length === 0) throw NotFound('Assignment group not found');
      const group = groupResult.rows[0] as { id: string; name: string; manager_id: string | null };

      const insertResult = await client.query(
        `INSERT INTO assignment_group_members (tenant_id, group_id, user_id)
         VALUES ($1, $2, $3)
         ON CONFLICT (tenant_id, group_id, user_id) DO NOTHING
         RETURNING user_id`,
        [tenantId, group.id, userId],
      );
      const added = insertResult.rows.length > 0;

      res.json({
        success: true,
        added,
        group_id: group.id,
        group_name: group.name,
        group_manager_id: group.manager_id,
        user_id: userId,
      });
      });
    } catch (err) {
      next(err);
    }
  },
);

// ─── POST /api/catalog/automation/create-laptop-ci ───
// Helper endpoint for demo catalog automation state machines.
router.post(
  '/automation/create-laptop-ci',
  requireAutomationSharedKey,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const requestId = typeof req.body?.request_id === 'string' ? req.body.request_id.trim() : '';
      const assetTag = typeof req.body?.asset_tag === 'string' ? req.body.asset_tag.trim() : '';
      const serialNumber = typeof req.body?.serial_number === 'string' ? req.body.serial_number.trim() : '';
      const vendorOrderId = typeof req.body?.vendor_order_id === 'string' ? req.body.vendor_order_id.trim() : '';
      if (!requestId) throw BadRequest('request_id is required');

      await withAutomationTenantClient(req, requestId, async (client, tenantId) => {
      const requestRes = await client.query(
        `SELECT id, tenant_id, requester_id, requested_for, form_data
         FROM requests
         WHERE id = $1`,
        [requestId],
      );
      if (requestRes.rows.length === 0) throw NotFound('Request not found');
      const requestRow = requestRes.rows[0] as {
        tenant_id: string;
        requester_id: string;
        requested_for: string | null;
        form_data: Record<string, unknown> | null;
      };
      const targetUserId = requestRow.requested_for || requestRow.requester_id;
      const formData = requestRow.form_data && typeof requestRow.form_data === 'object' ? requestRow.form_data : {};
      const osPreferenceRaw = typeof formData.os_preference === 'string' ? formData.os_preference : '';
      const osPreference = osPreferenceRaw.trim() || 'Windows 11';

      const classRes = await client.query(
        `SELECT id
         FROM ci_classes
         WHERE tenant_id = $1
           AND name = 'laptop'
         LIMIT 1`,
        [tenantId],
      );
      if (classRes.rows.length === 0) {
        throw NotFound('CI class "laptop" not found');
      }
      const classId = String(classRes.rows[0].id);

      const normalizedAssetTag = assetTag || `LAP-${Date.now().toString().slice(-8)}`;
      const ciName = normalizedAssetTag.toLowerCase();
      const ciDisplayName = `Laptop ${normalizedAssetTag}`;
      const attributes = {
        asset_tag: normalizedAssetTag,
        serial_number: serialNumber || null,
        os: osPreference,
        procurement_order_id: vendorOrderId || null,
      };

      const ciResult = await client.query(
        `INSERT INTO configuration_items (
          tenant_id, class_id, name, display_name, status, environment,
          attributes, managed_by, assigned_to, notes
        ) VALUES (
          $1, $2, $3, $4, 'installed', 'production', $5::jsonb, $6, $6, $7
        ) RETURNING id, name, display_name, assigned_to`,
        [
          tenantId,
          classId,
          ciName,
          ciDisplayName,
          JSON.stringify(attributes),
          targetUserId,
          'Created by catalog automation (New Laptop workflow).',
        ],
      );
      const createdCi = ciResult.rows[0] as { id: string; name: string; display_name: string; assigned_to: string };

      await client.query(
        `INSERT INTO ci_history (tenant_id, ci_id, changed_by, change_type, new_value)
         VALUES ($1, $2, $3, 'create', $4)`,
        [tenantId, createdCi.id, targetUserId, JSON.stringify(createdCi)],
      );

      res.json({
        success: true,
        ci_id: createdCi.id,
        ci_name: createdCi.name,
        ci_display_name: createdCi.display_name,
        assigned_to: createdCi.assigned_to,
      });
      });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/automation/ci/create',
  requireAutomationSharedKey,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const requestId = typeof req.body?.request_id === 'string' ? req.body.request_id.trim() : '';
      const className = typeof req.body?.class_name === 'string' ? req.body.class_name.trim() : '';
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const displayName = typeof req.body?.display_name === 'string' ? req.body.display_name.trim() : '';
      const status = typeof req.body?.status === 'string' ? req.body.status.trim() : 'installed';
      const environment = typeof req.body?.environment === 'string' ? req.body.environment.trim() : 'production';
      const attributes =
        req.body?.attributes && typeof req.body.attributes === 'object' && !Array.isArray(req.body.attributes)
          ? (req.body.attributes as Record<string, unknown>)
          : {};
      if (!requestId) throw BadRequest('request_id is required');
      if (!className) throw BadRequest('class_name is required');
      if (!name) throw BadRequest('name is required');

      await withAutomationTenantClient(req, requestId, async (client, tenantId) => {
      const requestRes = await client.query(
        `SELECT tenant_id, requester_id, requested_for
         FROM requests
         WHERE id = $1`,
        [requestId],
      );
      if (requestRes.rows.length === 0) throw NotFound('Request not found');
      const changedBy = String(requestRes.rows[0].requested_for || requestRes.rows[0].requester_id);

      const classRes = await client.query(
        `SELECT id
         FROM ci_classes
         WHERE tenant_id = $1
           AND lower(name) = lower($2)
         LIMIT 1`,
        [tenantId, className],
      );
      if (classRes.rows.length === 0) throw NotFound(`CI class "${className}" not found`);
      const classId = String(classRes.rows[0].id);

      const ciResult = await client.query(
        `INSERT INTO configuration_items (
          tenant_id, class_id, name, display_name, status, environment, attributes, managed_by, assigned_to
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7::jsonb, $8, $8
        ) RETURNING id, class_id, name, display_name, status, environment, attributes`,
        [tenantId, classId, name, displayName || name, status, environment, JSON.stringify(attributes), changedBy],
      );
      const created = ciResult.rows[0];

      await client.query(
        `INSERT INTO ci_history (tenant_id, ci_id, changed_by, change_type, new_value)
         VALUES ($1, $2, $3, 'create', $4::jsonb)`,
        [tenantId, created.id, changedBy, JSON.stringify(created)],
      );

      res.json({ success: true, ci: created });
      });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/automation/ci/lookup',
  requireAutomationSharedKey,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const requestId = typeof req.body?.request_id === 'string' ? req.body.request_id.trim() : '';
      const className = typeof req.body?.class_name === 'string' ? req.body.class_name.trim() : '';
      const limitRaw = Number(req.body?.limit ?? 10);
      const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(Math.floor(limitRaw), 100)) : 10;
      const attributes =
        req.body?.attributes && typeof req.body.attributes === 'object' && !Array.isArray(req.body.attributes)
          ? (req.body.attributes as Record<string, unknown>)
          : null;
      if (!requestId) throw BadRequest('request_id is required');

      await withAutomationTenantClient(req, requestId, async (client, tenantId) => {

      const params: unknown[] = [tenantId];
      const where: string[] = ['ci.tenant_id = $1'];
      if (className) {
        params.push(className);
        where.push(`lower(cc.name) = lower($${params.length})`);
      }
      if (attributes) {
        params.push(JSON.stringify(attributes));
        where.push(`ci.attributes @> $${params.length}::jsonb`);
      }
      params.push(limit);

      const result = await client.query(
        `SELECT ci.id, ci.class_id, cc.name AS class_name, ci.name, ci.display_name, ci.status, ci.environment, ci.attributes
         FROM configuration_items ci
         JOIN ci_classes cc ON cc.id = ci.class_id
         WHERE ${where.join(' AND ')}
         ORDER BY ci.updated_at DESC, ci.created_at DESC
         LIMIT $${params.length}`,
        params,
      );

      res.json({
        success: true,
        count: result.rows.length,
        items: result.rows,
      });
      });
    } catch (err) {
      next(err);
    }
  },
);

router.use(authenticate, setTenantRLS, releaseTenantClient);
router.use('/fulfillment-models', fulfillmentModelRoutes);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.uploads.maxFileSize },
});

function ensureDir(dir: string) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function canManageCatalog(req: Request): boolean {
  const roles = req.user?.roles ?? [];
  return roles.includes('admin') || roles.includes('catalog_designer');
}

// ─── GET /api/catalog/categories ───
router.get('/categories', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const includeInactive = req.query.include_inactive === 'true' && canManageCatalog(req);
    const result = await client.query(
      `SELECT sc.*,
              (SELECT count(*)::int FROM service_items si WHERE si.category_id = sc.id) AS item_count
       FROM service_categories sc
       ${includeInactive ? '' : 'WHERE sc.is_active = true'}
       ORDER BY sc.sort_order, sc.name`,
    );
    const categories = await localizeCatalogCategories(req, client, result.rows, includeInactive);
    res.json({ categories });
  } catch (err) {
    next(err);
  }
});

// ─── GET /api/catalog/locations (for location_ref fields) ───
router.get('/locations', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const result = await client.query(
      'SELECT id, name, city, is_active FROM locations ORDER BY name',
    );
    res.json({ locations: result.rows });
  } catch (err) {
    next(err);
  }
});

// ─── GET /api/catalog/cost-centers (for cost_center_ref fields) ───
router.get('/cost-centers', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const result = await client.query(
      'SELECT id, code, name, is_active FROM cost_centers ORDER BY code, name',
    );
    res.json({ cost_centers: result.rows });
  } catch (err) {
    next(err);
  }
});

// ─── POST /api/catalog/categories ───
router.post(
  '/categories',
  requireRole('admin', 'catalog_designer'),
  validateBody(createCategorySchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const client = getRequestClient(req);
      const { name, description, icon, sort_order, translations } = req.body;
      const result = await client.query(
        `INSERT INTO service_categories (tenant_id, name, description, icon, sort_order)
         VALUES (current_tenant_id(), $1, $2, $3, $4) RETURNING *`,
        [name, description || null, icon || 'folder', sort_order || 0],
      );
      const category = result.rows[0];
      if (translations !== undefined) {
        await replaceCategoryTranslations(client, category.id, normalizeCategoryTranslations(translations));
      }
      const stored = await loadCategoryTranslations(client, [category.id]);
      res.status(201).json({ ...category, translations: stored.get(category.id) || [] });
    } catch (err) {
      next(err);
    }
  },
);

// ─── PATCH /api/catalog/categories/:id ───
router.patch(
  '/categories/:id',
  requireRole('admin', 'catalog_designer'),
  validateBody(updateCategorySchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const client = getRequestClient(req);
      const { name, description, icon, sort_order, is_active, translations } = req.body;
      const sets: string[] = [];
      const vals: unknown[] = [];
      let i = 1;
      if (name !== undefined) { sets.push(`name = $${i++}`); vals.push(name); }
      if (description !== undefined) { sets.push(`description = $${i++}`); vals.push(description || null); }
      if (icon !== undefined) { sets.push(`icon = $${i++}`); vals.push(icon || 'folder'); }
      if (sort_order !== undefined) { sets.push(`sort_order = $${i++}`); vals.push(sort_order); }
      if (is_active !== undefined) { sets.push(`is_active = $${i++}`); vals.push(is_active); }
      if (sets.length === 0 && translations === undefined) {
        const current = await client.query(
          'SELECT * FROM service_categories WHERE id = $1',
          [req.params.id],
        );
        if (!current.rows[0]) throw NotFound('Category not found');
        const stored = await loadCategoryTranslations(client, [current.rows[0].id]);
        res.json({ ...current.rows[0], translations: stored.get(current.rows[0].id) || [] });
        return;
      }
      let category = null as Record<string, unknown> | null;
      if (sets.length > 0) {
        vals.push(req.params.id);
        const result = await client.query(
          `UPDATE service_categories SET ${sets.join(', ')} WHERE id = $${i} RETURNING *`,
          vals,
        );
        if (!result.rows[0]) throw NotFound('Category not found');
        category = result.rows[0];
      } else {
        const current = await client.query(
          'SELECT * FROM service_categories WHERE id = $1',
          [req.params.id],
        );
        if (!current.rows[0]) throw NotFound('Category not found');
        category = current.rows[0];
      }
      if (translations !== undefined) {
        await replaceCategoryTranslations(client, String(category!.id), normalizeCategoryTranslations(translations));
      }
      const stored = await loadCategoryTranslations(client, [String(category!.id)]);
      res.json({ ...category, translations: stored.get(String(category!.id)) || [] });
    } catch (err) {
      next(err);
    }
  },
);

// ─── GET /api/catalog/items ───
router.get('/items', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const categoryId = req.query.category_id;
    const includeInactive = req.query.include_inactive === 'true' && canManageCatalog(req);

    let sql = `
      SELECT si.*, sc.name AS category_name,
             (SELECT count(*)::int FROM catalog_tasks ct WHERE ct.service_item_id = si.id) AS task_count
      FROM service_items si
      JOIN service_categories sc ON sc.id = si.category_id
    `;
    const params: unknown[] = [];
    const conditions: string[] = [];

    if (!includeInactive) {
      conditions.push('si.is_active = true');
    }
    if (categoryId) {
      params.push(categoryId);
      conditions.push(`si.category_id = $${params.length}`);
    }
    if (conditions.length) {
      sql += ' WHERE ' + conditions.join(' AND ');
    }
    sql += ' ORDER BY sc.sort_order, si.name';

    const result = await client.query(sql, params);
    const items = await localizeCatalogItems(req, client, result.rows, includeInactive);
    res.json({ items });
  } catch (err) {
    next(err);
  }
});

// ─── GET /api/catalog/items/:id ───
router.get('/items/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const result = await client.query(
      `SELECT si.*, sc.name AS category_name
       FROM service_items si
       JOIN service_categories sc ON sc.id = si.category_id
       WHERE si.id = $1`,
      [req.params.id],
    );
    if (result.rows.length === 0) throw NotFound('Service item not found');
    const designer = canManageCatalog(req) && req.query.include_translations === 'true';
    const [item] = await localizeCatalogItems(req, client, result.rows, designer);
    res.json(item);
  } catch (err) {
    next(err);
  }
});

// ─── POST /api/catalog/items ───
router.post(
  '/items',
  requireRole('admin', 'catalog_designer'),
  validateBody(createServiceItemSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const client = getRequestClient(req);
      const {
        category_id, name, short_description, description,
          icon, price, custom_attributes, form_schema, approval_required, sla_hours,
        fulfillment_model_id, creates_incident, incident_template_id, translations,
      } = req.body;

      await assertServiceItemFulfillment({
        client,
        serviceItemId: null,
        fulfillmentModelId: fulfillment_model_id || null,
        activating: Boolean(fulfillment_model_id),
        createsIncident: Boolean(creates_incident),
      });

      const result = await client.query(
        `INSERT INTO service_items (
          tenant_id, category_id, fulfillment_model_id, name, short_description, description,
          icon, price, custom_attributes, form_schema, approval_required, sla_hours,
          creates_incident, incident_template_id
        ) VALUES (
          current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13
        ) RETURNING *`,
        [
          category_id, fulfillment_model_id || null, name, short_description || null, description || null,
          icon || 'box', price ?? null, JSON.stringify(custom_attributes || {}),
          JSON.stringify(form_schema), approval_required, sla_hours || 72,
          Boolean(creates_incident), incident_template_id || null,
        ],
      );
      const created = result.rows[0];
      if (translations !== undefined) {
        await replaceItemTranslations(client, created.id, normalizeItemTranslations(translations));
      }
      const stored = await loadItemTranslations(client, [created.id]);
      res.status(201).json({ ...created, translations: stored.get(created.id) || [] });
    } catch (err) {
      next(err);
    }
  },
);

// ─── PUT /api/catalog/items/:id ───
router.put(
  '/items/:id',
  requireRole('admin', 'catalog_designer'),
  validateBody(updateServiceItemSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const client = getRequestClient(req);
      const {
        category_id, name, short_description, description,
        icon, price, custom_attributes, form_schema, approval_required, sla_hours, is_active,
        creates_incident, incident_template_id, translations,
      } = req.body;
      const modelProvided = Object.prototype.hasOwnProperty.call(req.body, 'fulfillment_model_id');
      const existing = await client.query(
        `SELECT fulfillment_model_id, is_active, creates_incident FROM service_items WHERE id = $1`,
        [req.params.id],
      );
      if (existing.rows.length === 0) throw NotFound('Service item not found');
      const current = existing.rows[0] as {
        fulfillment_model_id: string | null;
        is_active: boolean;
        creates_incident: boolean;
      };
      const nextModelId = modelProvided
        ? (req.body.fulfillment_model_id || null)
        : current.fulfillment_model_id;
      const nextActive = is_active === undefined || is_active === null
        ? current.is_active
        : is_active === true;
      const nextCreatesIncident = creates_incident === undefined || creates_incident === null
        ? current.creates_incident === true
        : creates_incident === true;

      try {
        await assertServiceItemFulfillment({
          client,
          serviceItemId: String(req.params.id),
          fulfillmentModelId: nextModelId,
          activating: nextActive,
          createsIncident: nextCreatesIncident,
        });
      } catch (err) {
        if (err instanceof Error && err.message.startsWith('Cannot activate a service item without')) {
          res.json({ success: false, error: err.message });
          return;
        }
        throw err;
      }

      const result = await client.query(
        `UPDATE service_items SET
          category_id = COALESCE($1, category_id),
          name = COALESCE($2, name),
          short_description = $3,
          description = $4,
          icon = COALESCE($5, icon),
          price = $6,
          custom_attributes = COALESCE($7, custom_attributes),
          form_schema = COALESCE($8, form_schema),
          approval_required = COALESCE($9, approval_required),
          sla_hours = COALESCE($10, sla_hours),
          is_active = COALESCE($11, is_active),
          fulfillment_model_id = CASE WHEN $12::boolean THEN $13::uuid ELSE fulfillment_model_id END,
          creates_incident = COALESCE($15, creates_incident),
          incident_template_id = COALESCE($16, incident_template_id),
          updated_at = now()
        WHERE id = $14
        RETURNING *`,
        [
          category_id || null, name || null,
          short_description ?? null, description ?? null,
          icon || null, price ?? null,
          custom_attributes ? JSON.stringify(custom_attributes) : null,
          form_schema ? JSON.stringify(form_schema) : null,
          approval_required ?? null, sla_hours ?? null, is_active ?? null,
          modelProvided, nextModelId,
          req.params.id,
          creates_incident ?? null, incident_template_id ?? null,
        ],
      );
      if (result.rows.length === 0) throw NotFound('Service item not found');
      const updated = result.rows[0];
      if (translations !== undefined) {
        await replaceItemTranslations(client, updated.id, normalizeItemTranslations(translations));
      }
      const stored = await loadItemTranslations(client, [updated.id]);
      res.json({ ...updated, translations: stored.get(updated.id) || [] });
    } catch (err) {
      next(err);
    }
  },
);

// ─── POST /api/catalog/items/:id/picture ───
router.post(
  '/items/:id/picture',
  requireRole('admin', 'catalog_designer'),
  upload.single('file'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const client = getRequestClient(req);
      const file = req.file;
      if (!file) { res.status(400).json({ error: 'No file uploaded' }); return; }
      const rawExt = path.extname(path.basename(file.originalname)).toLowerCase();
      if (rawExt === '.svg' || rawExt === '.svgz' || file.mimetype.toLowerCase().includes('svg')) {
        res.status(400).json({ error: 'SVG uploads are not allowed for security reasons; use PNG, JPEG, GIF, or WebP' });
        return;
      }

      const itemId = assertUuidParam(
        Array.isArray(req.params.id) ? req.params.id[0] : req.params.id,
      );
      const ext = safeImageExtension(file.originalname);
      const storageKey = `catalog/${itemId}/${crypto.randomUUID()}${ext}`;
      const fullPath = resolveUploadPath(config.uploads.dir, storageKey);

      ensureDir(path.dirname(fullPath));
      fs.writeFileSync(fullPath, file.buffer);

      // Remove old picture if exists
      const old = await client.query('SELECT picture_storage_key FROM service_items WHERE id = $1', [itemId]);
      if (old.rows[0]?.picture_storage_key) {
        try {
          fs.unlinkSync(resolveUploadPath(config.uploads.dir, old.rows[0].picture_storage_key as string));
        } catch { /* ignore */ }
      }

      const result = await client.query(
        'UPDATE service_items SET picture_storage_key = $1, updated_at = now() WHERE id = $2 RETURNING *',
        [storageKey, itemId],
      );
      if (result.rows.length === 0) throw NotFound('Service item not found');
      const stored = await loadItemTranslations(client, [result.rows[0].id]);
      res.json({ ...result.rows[0], translations: stored.get(result.rows[0].id) || [] });
    } catch (err) {
      if (err instanceof UnsafeUploadPathError) {
        next(BadRequest(err.message));
        return;
      }
      next(err);
    }
  },
);

// ─── GET /api/catalog/items/:id/picture ───
router.get('/items/:id/picture', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const client = getRequestClient(req);
    const result = await client.query('SELECT picture_storage_key FROM service_items WHERE id = $1', [req.params.id]);
    if (result.rows.length === 0 || !result.rows[0].picture_storage_key) {
      res.status(204).end(); return;
    }
    let fullPath: string;
    try {
      fullPath = resolveUploadPath(config.uploads.dir, result.rows[0].picture_storage_key as string);
    } catch {
      res.status(204).end(); return;
    }
    if (!fs.existsSync(fullPath)) { res.status(204).end(); return; }

    const ext = path.extname(fullPath).toLowerCase();
    const mimeMap: Record<string, string> = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp' };
    res.setHeader('Content-Type', mimeMap[ext] || 'application/octet-stream');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    fs.createReadStream(fullPath).pipe(res);
  } catch (err) {
    next(err);
  }
});

// ─── DELETE /api/catalog/items/:id/picture ───
router.delete('/items/:id/picture', requireRole('admin', 'catalog_designer'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const client = getRequestClient(req);
      const old = await client.query('SELECT picture_storage_key FROM service_items WHERE id = $1', [req.params.id]);
      if (old.rows[0]?.picture_storage_key) {
        try {
          fs.unlinkSync(resolveUploadPath(config.uploads.dir, old.rows[0].picture_storage_key as string));
        } catch { /* ignore */ }
      }
      await client.query('UPDATE service_items SET picture_storage_key = NULL, updated_at = now() WHERE id = $1', [req.params.id]);
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  },
);

function unlinkCatalogPicture(storageKey: string | null): void {
  if (!storageKey) return;
  try {
    fs.unlinkSync(resolveUploadPath(config.uploads.dir, storageKey));
  } catch {
    /* file may already be gone */
  }
}

// ─── DELETE /api/catalog/items/:id ───
// Without ?permanent=true this deactivates the item. Permanent delete is only
// allowed for an inactive item, and it removes that item's catalog tasks.
// Submitted requests keep a required reference to the item, so those items stay.
router.delete('/items/:id', requireRole('admin', 'catalog_designer'),
  async (req: Request, res: Response, next: NextFunction) => {
    const permanent = req.query.permanent === 'true';
    const client = getRequestClient(req);
    try {
      if (!permanent) {
        await client.query(
          'UPDATE service_items SET is_active = false, updated_at = now() WHERE id = $1',
          [req.params.id],
        );
        res.json({ success: true });
        return;
      }

      await client.query('BEGIN');
      try {
        const item = await client.query(
          'SELECT id, is_active, picture_storage_key FROM service_items WHERE id = $1 FOR UPDATE',
          [req.params.id],
        );
        if (item.rows.length === 0) throw NotFound('Service item not found');
        if (item.rows[0].is_active) {
          throw BadRequest('Deactivate the service item before deleting it');
        }

        const used = await client.query(
          'SELECT count(*)::int AS count FROM requests WHERE service_item_id = $1',
          [req.params.id],
        );
        const requestCount = Number(used.rows[0]?.count ?? 0);
        if (requestCount > 0) {
          await client.query('ROLLBACK');
          res.json({
            success: false,
            error: `This service item is used by ${requestCount} existing request${requestCount === 1 ? '' : 's'} and cannot be deleted`,
          });
          return;
        }

        await client.query('DELETE FROM cart_items WHERE service_item_id = $1', [req.params.id]);
        await client.query(
          `UPDATE request_tasks
             SET catalog_task_id = NULL
           WHERE catalog_task_id IN (SELECT id FROM catalog_tasks WHERE service_item_id = $1)`,
          [req.params.id],
        );
        const tasks = await client.query(
          'DELETE FROM catalog_tasks WHERE service_item_id = $1',
          [req.params.id],
        );
        const deleted = await client.query(
          'DELETE FROM service_items WHERE id = $1 AND is_active = false',
          [req.params.id],
        );
        if ((deleted.rowCount ?? 0) === 0) throw NotFound('Service item not found');

        await client.query('COMMIT');
        unlinkCatalogPicture(item.rows[0].picture_storage_key as string | null);
        res.json({ success: true, deleted_tasks: tasks.rowCount ?? 0 });
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      }
    } catch (err) {
      next(err);
    }
  },
);

// ─── GET /api/catalog/tasks ───
router.get('/tasks', requireRole('admin', 'catalog_designer', 'fulfiller'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const result = await client.query(
      `SELECT ct.*, si.name AS service_item_name, sc.name AS category_name,
              ag.name AS assigned_group_name,
              si.is_active AS service_item_is_active
       FROM catalog_tasks ct
       JOIN service_items si ON si.id = ct.service_item_id
       JOIN service_categories sc ON sc.id = si.category_id
       LEFT JOIN assignment_groups ag ON ag.id = ct.assigned_group_id
       ORDER BY ag.name NULLS LAST, si.name, ct.task_order, ct.created_at`,
    );
    const canSeeAutomationConfig = canManageCatalog(req);
    const tasks = canSeeAutomationConfig
      ? result.rows
      : result.rows.map(({ automation_config: _hidden, ...rest }) => rest);
    res.json({ tasks });
  } catch (err) {
    next(err);
  }
});

// ─── GET /api/catalog/items/:id/tasks ───
router.get('/items/:id/tasks', requireRole('admin', 'catalog_designer', 'fulfiller'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const result = await client.query(
      `SELECT ct.*, ag.name AS assigned_group_name
       FROM catalog_tasks ct
       LEFT JOIN assignment_groups ag ON ag.id = ct.assigned_group_id
       WHERE ct.service_item_id = $1
       ORDER BY ct.task_order, ct.created_at`,
      [req.params.id],
    );
    const canSeeAutomationConfig = canManageCatalog(req);
    const tasks = canSeeAutomationConfig
      ? result.rows
      : result.rows.map(({ automation_config: _hidden, ...rest }) => rest);
    res.json({ tasks });
  } catch (err) {
    next(err);
  }
});

// ─── POST /api/catalog/items/:id/tasks ───
router.post('/items/:id/tasks', requireRole('admin', 'catalog_designer'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const client = getRequestClient(req);
      const { name, description, instructions, task_type, task_order, assigned_group_id, sla_hours, automation_config } = req.body;
      if (!name || !task_type) { res.status(400).json({ error: 'name and task_type are required' }); return; }
      await assertItemHasNoFulfillmentModel(client, String(req.params.id));
      let automationJson: Record<string, unknown> = {};
      if (automation_config !== undefined && automation_config !== null) {
        if (typeof automation_config !== 'object' || Array.isArray(automation_config)) {
          res.status(400).json({ error: 'automation_config must be a JSON object' });
          return;
        }
        automationJson = automation_config as Record<string, unknown>;
      }
      if (task_type === 'automated') {
        const { errors } = validateAndParseAutomationConfig(automationJson);
        if (errors.length > 0) {
          res.status(400).json({ error: 'Invalid automation_config', details: errors });
          return;
        }
        const slugRefs = collectCredentialSlugsFromAutomationConfig(automationJson);
        await ensureCredentialSlugsExist(client, slugRefs);
      }

      const result = await client.query(
        `INSERT INTO catalog_tasks (
          tenant_id, service_item_id, name, description, instructions,
          task_type, task_order, assigned_group_id, sla_hours, automation_config
        ) VALUES (
          current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb
        ) RETURNING *`,
        [req.params.id, name, description || null, instructions || null, task_type, task_order || 1, assigned_group_id || null, sla_hours || null, JSON.stringify(automationJson)],
      );
      res.status(201).json(result.rows[0]);
    } catch (err) {
      next(err);
    }
  },
);

// ─── PUT /api/catalog/items/:id/tasks/:taskId ───
router.put('/items/:id/tasks/:taskId', requireRole('admin', 'catalog_designer'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const client = getRequestClient(req);
      const { name, description, instructions, task_type, task_order, assigned_group_id, sla_hours, is_active, automation_config } = req.body;
      await assertItemHasNoFulfillmentModel(client, String(req.params.id));

      let automationSql = '';
      const params: unknown[] = [name, description ?? null, instructions ?? null, task_type, task_order, assigned_group_id || null, sla_hours || null, is_active, req.params.taskId, req.params.id];
      if (Object.prototype.hasOwnProperty.call(req.body, 'automation_config')) {
        if (automation_config !== undefined && automation_config !== null &&
            (typeof automation_config !== 'object' || Array.isArray(automation_config))) {
          res.status(400).json({ error: 'automation_config must be a JSON object' });
          return;
        }
        if (task_type === 'automated') {
          const { errors } = validateAndParseAutomationConfig(automation_config ?? {});
          if (errors.length > 0) {
            res.status(400).json({ error: 'Invalid automation_config', details: errors });
            return;
          }
          const slugRefs = collectCredentialSlugsFromAutomationConfig(automation_config ?? {});
          await ensureCredentialSlugsExist(client, slugRefs);
        }
        automationSql = ', automation_config = COALESCE($11::jsonb, \'{}\'::jsonb)';
        params.push(JSON.stringify(automation_config ?? {}));
      }

      const result = await client.query(
        `UPDATE catalog_tasks SET
          name = COALESCE($1, name), description = $2, instructions = $3,
          task_type = COALESCE($4, task_type), task_order = COALESCE($5, task_order),
          assigned_group_id = $6, sla_hours = $7, is_active = COALESCE($8, is_active)${automationSql}, updated_at = now()
        WHERE id = $9 AND service_item_id = $10 RETURNING *`,
        params,
      );
      if (result.rows.length === 0) throw NotFound('Task definition not found');
      res.json(result.rows[0]);
    } catch (err) {
      next(err);
    }
  },
);

// ─── DELETE /api/catalog/items/:id/tasks/:taskId ───
router.delete('/items/:id/tasks/:taskId', requireRole('admin', 'catalog_designer'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const client = getRequestClient(req);
      await client.query('DELETE FROM catalog_tasks WHERE id = $1 AND service_item_id = $2', [req.params.taskId, req.params.id]);
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
