/* SPDX-License-Identifier: AGPL-3.0-only */
// ─── Nova Suite – CMDB Routes ───
// CI Classes:
//   GET    /api/cmdb/classes
//   POST   /api/cmdb/classes
// Configuration Items:
//   GET    /api/cmdb/items
//   POST   /api/cmdb/items
//   GET    /api/cmdb/items/:id
//   PATCH  /api/cmdb/items/:id
//   GET    /api/cmdb/items/:id/history
//   GET    /api/cmdb/items/:id/impact
// Relationships:
//   GET    /api/cmdb/relationships
//   POST   /api/cmdb/relationships
//   DELETE /api/cmdb/relationships/:id
// Work overlay:
//   GET    /api/cmdb/work-overlay

import { Router, Request, Response, NextFunction } from 'express';
import type { PoolClient } from 'pg';
import { db } from '../../data/db';
import {
  authenticate,
  requireRole,
  getRequestClient,
  setTenantRLS,
  releaseTenantClient,
} from '../../middleware/auth';
import { validateBody, validateQuery } from '../../middleware/validate';
import {
  createCIClassSchema,
  updateCIClassSchema,
  createCISchema,
  updateCISchema,
  createCIRelationshipSchema,
  paginationSchema,
} from '../../domain/schemas';
import { AppError, NotFound, Conflict, Forbidden, BadRequest } from '../../middleware/errorHandler';
import { hasConfigurationRole } from '../roles';
import { currentSortValueSql, keysetNeighborClauses } from '../../domain/keyset-nav';
import { parseUuidList } from '../../domain/cmdb-service-map';
import { loadWorkOverlay } from './work';
import { loadCustomFieldsMap, upsertCustomFields } from '../../domain/custom-fields';

const router = Router();

async function assertCiAccess(req: Request, ciId: string): Promise<{ managed_by: string | null; assigned_to: string | null }> {
  const client = getRequestClient(req);
  const result = await client.query(
    'SELECT managed_by, assigned_to FROM configuration_items WHERE id = $1',
    [ciId],
  );
  if (result.rows.length === 0) {
    throw NotFound('Configuration item not found');
  }
  const ci = result.rows[0] as { managed_by: string | null; assigned_to: string | null };
  if (
    !hasConfigurationRole(req)
    && ci.managed_by !== req.user!.id
    && ci.assigned_to !== req.user!.id
  ) {
    throw Forbidden('Insufficient permissions');
  }
  return ci;
}

function applyCiVisibilityFilter(
  req: Request,
  conditions: string[],
  params: unknown[],
  idx: number,
  isPicker = false,
): number {
  if (hasConfigurationRole(req) || isPicker) return idx;
  idx++;
  conditions.push(`(ci.managed_by = $${idx} OR ci.assigned_to = $${idx})`);
  params.push(req.user!.id);
  return idx;
}

// All CMDB routes require auth + tenant context
router.use(authenticate, setTenantRLS, releaseTenantClient);

async function assertParentClass(
  client: PoolClient,
  parentId: string | null,
  classId?: string,
): Promise<void> {
  if (!parentId) return;
  if (classId && parentId === classId) {
    throw BadRequest('A class cannot be its own parent');
  }
  const parent = await client.query('SELECT id FROM ci_classes WHERE id = $1', [parentId]);
  if (parent.rows.length === 0) {
    throw BadRequest('Parent class not found');
  }
  if (!classId) return;
  const cycle = await client.query(
    `WITH RECURSIVE chain AS (
       SELECT id, parent_class, 1 AS depth
       FROM ci_classes
       WHERE id = $1
       UNION ALL
       SELECT c.id, c.parent_class, chain.depth + 1
       FROM ci_classes c
       JOIN chain ON c.id = chain.parent_class
       WHERE chain.parent_class IS NOT NULL AND chain.depth < 50
     )
     SELECT 1 FROM chain WHERE id = $2 LIMIT 1`,
    [parentId, classId],
  );
  if (cycle.rows.length > 0) {
    throw BadRequest('That parent would create a cycle in the class hierarchy');
  }
}

// ════════════════════════════════════════
// CI CLASSES
// ════════════════════════════════════════

// ─── GET /api/cmdb/classes ───
router.get('/classes', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const restricted = !hasConfigurationRole(req);
    const result = await client.query(
      `SELECT cc.*, COALESCE(ci_counts.ci_count, 0)::int AS ci_count
       FROM ci_classes cc
       LEFT JOIN (
         SELECT class_id, COUNT(*)::int AS ci_count
         FROM configuration_items
         WHERE $1::uuid IS NULL OR managed_by = $1 OR assigned_to = $1
         GROUP BY class_id
       ) ci_counts ON ci_counts.class_id = cc.id
       ORDER BY cc.display_name`,
      [restricted ? req.user!.id : null],
    );
    res.json({ classes: result.rows });
  } catch (err) {
    next(err);
  }
});

// ─── POST /api/cmdb/classes ───
router.post(
  '/classes',
  requireRole('admin', 'configuration_manager'),
  validateBody(createCIClassSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const client = getRequestClient(req);
      const { name, display_name, description, parent_class, attributes, icon, is_active } = req.body;
      await assertParentClass(client, parent_class || null);

      const result = await client.query(
        `INSERT INTO ci_classes (
          tenant_id, name, display_name, description, parent_class, attributes, icon, is_active
        ) VALUES (
          current_tenant_id(), $1, $2, $3, $4, $5, $6, $7
        ) RETURNING *`,
        [name, display_name, description || null, parent_class || null, JSON.stringify(attributes), icon || 'server', is_active ?? true],
      );

      res.status(201).json(result.rows[0]);
    } catch (err) {
      next(err);
    }
  },
);

// ─── PUT /api/cmdb/classes/:id ───
router.put(
  '/classes/:id',
  requireRole('admin', 'configuration_manager'),
  validateBody(updateCIClassSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const client = getRequestClient(req);
      const classId = req.params.id;

      const existing = await client.query('SELECT * FROM ci_classes WHERE id = $1', [classId]);
      if (existing.rows.length === 0) {
        throw NotFound('CI class not found');
      }

      const { display_name, description, parent_class, attributes, icon, is_active } = req.body;
      if (parent_class !== undefined) {
        const currentId = Array.isArray(classId) ? classId[0] : classId;
        await assertParentClass(client, parent_class || null, currentId);
      }
      const setClauses: string[] = [];
      const params: unknown[] = [];
      let idx = 0;

      if (display_name !== undefined) { idx++; setClauses.push(`display_name = $${idx}`); params.push(display_name); }
      if (description !== undefined) { idx++; setClauses.push(`description = $${idx}`); params.push(description || null); }
      if (parent_class !== undefined) { idx++; setClauses.push(`parent_class = $${idx}`); params.push(parent_class || null); }
      if (attributes !== undefined) { idx++; setClauses.push(`attributes = $${idx}`); params.push(JSON.stringify(attributes)); }
      if (icon !== undefined) { idx++; setClauses.push(`icon = $${idx}`); params.push(icon); }
      if (is_active !== undefined) { idx++; setClauses.push(`is_active = $${idx}`); params.push(Boolean(is_active)); }

      if (setClauses.length === 0) {
        res.json(existing.rows[0]);
        return;
      }

      setClauses.push('updated_at = now()');
      idx++;
      params.push(classId);

      const result = await client.query(
        `UPDATE ci_classes SET ${setClauses.join(', ')} WHERE id = $${idx} RETURNING *`,
        params,
      );

      res.json(result.rows[0]);
    } catch (err) {
      next(err);
    }
  },
);

// ─── DELETE /api/cmdb/classes/:id ───
router.delete(
  '/classes/:id',
  requireRole('admin'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const client = getRequestClient(req);
      const classId = req.params.id;

      const ciCount = await client.query(
        'SELECT count(*) FROM configuration_items WHERE class_id = $1',
        [classId],
      );
      if (parseInt(ciCount.rows[0].count, 10) > 0) {
        throw Conflict('Cannot delete a class that has existing configuration items');
      }

      const childCount = await client.query(
        'SELECT count(*) FROM ci_classes WHERE parent_class = $1',
        [classId],
      );
      if (parseInt(childCount.rows[0].count, 10) > 0) {
        throw Conflict('Cannot delete a class that still has child classes');
      }

      await client.query('DELETE FROM ci_classes WHERE id = $1', [classId]);
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  },
);

// ════════════════════════════════════════
// CONFIGURATION ITEMS
// ════════════════════════════════════════

// ─── GET /api/cmdb/items ───
router.get(
  '/items',
  validateQuery(paginationSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const client = getRequestClient(req);
      const page = Number(req.query.page) || 1;
      const limit = Number(req.query.limit) || 20;
      const offset = (page - 1) * limit;

      const conditions: string[] = [];
      const params: unknown[] = [];
      let idx = 0;

      // Non-config users see CIs they manage or are assigned to,
      // unless context=picker (used by form reference pickers in catalog)
      const isPicker = req.query.context === 'picker';
      idx = applyCiVisibilityFilter(req, conditions, params, idx, isPicker);

      if (req.query.class_id) {
        idx++;
        conditions.push(`ci.class_id = $${idx}`);
        params.push(req.query.class_id);
      }
      if (req.query.class) {
        idx++;
        if (req.query.include_descendants === 'true') {
          conditions.push(`cc.id IN (
            WITH RECURSIVE class_tree AS (
              SELECT id FROM ci_classes WHERE tenant_id = current_tenant_id() AND name = $${idx}
              UNION ALL
              SELECT child.id
                FROM ci_classes child
                JOIN class_tree parent ON child.parent_class = parent.id
            )
            SELECT id FROM class_tree
          )`);
        } else {
          conditions.push(`cc.name = $${idx}`);
        }
        params.push(req.query.class);
      }
      if (req.query.managed_by) {
        idx++;
        const mbVal = req.query.managed_by === '$current_user' ? req.user!.id : req.query.managed_by;
        conditions.push(`ci.managed_by = $${idx}`);
        params.push(mbVal);
      }
      if (req.query.assigned_to) {
        idx++;
        const assignedVal = req.query.assigned_to === '$current_user' ? req.user!.id : req.query.assigned_to;
        conditions.push(`ci.assigned_to = $${idx}`);
        params.push(assignedVal);
      }
      if (req.query.status) {
        idx++;
        conditions.push(`ci.status = $${idx}`);
        params.push(req.query.status);
      }
      if (req.query.environment) {
        idx++;
        conditions.push(`ci.environment = $${idx}`);
        params.push(req.query.environment);
      }
      if (req.query.is_active === 'true' || req.query.is_active === 'false') {
        idx++;
        conditions.push(`ci.is_active = $${idx}`);
        params.push(req.query.is_active === 'true');
      }
      if (req.query.search) {
        idx++;
        conditions.push(`(ci.name ILIKE $${idx} OR ci.display_name ILIKE $${idx})`);
        params.push(`%${req.query.search}%`);
      }

      // Per-column "starts with" filters (cf.column=value)
      const cfMap: Record<string, string> = {
        name: 'ci.name', display_name: 'ci.display_name',
        status: 'ci.status::text', environment: 'ci.environment',
        class_display_name: 'cc.display_name',
        managed_by_name: 'u.display_name',
        assigned_to_name: 'ua.display_name',
        supported_by_name: 'ag.name',
        location: 'l.name',
        external_id_1: 'ci.external_id_1',
        external_id_2: 'ci.external_id_2',
      };
      let needsExtraJoins = false;
      for (const [qKey, qVal] of Object.entries(req.query)) {
        if (typeof qKey === 'string' && qKey.startsWith('cf.') && typeof qVal === 'string' && qVal) {
          const col = cfMap[qKey.slice(3)];
          if (col) {
            idx++;
            conditions.push(`${col} ILIKE $${idx}`);
            params.push(`${qVal}%`);
            if (
              col.startsWith('cc.')
              || col.startsWith('u.')
              || col.startsWith('ua.')
              || col.startsWith('ag.')
              || col.startsWith('l.')
            ) {
              needsExtraJoins = true;
            }
          }
        }
      }

      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

      const needsClassJoin = !!req.query.class || needsExtraJoins || req.query.include_descendants === 'true';
      const countFrom = needsClassJoin
        ? `configuration_items ci JOIN ci_classes cc ON cc.id = ci.class_id
           LEFT JOIN users u ON u.id = ci.managed_by LEFT JOIN users ua ON ua.id = ci.assigned_to
           LEFT JOIN assignment_groups ag ON ag.id = ci.supported_by
           LEFT JOIN locations l ON l.id = ci.location_id`
        : 'configuration_items ci';
      const countResult = await client.query(
        `SELECT count(*) FROM ${countFrom} ${whereClause}`,
        params,
      );
      const total = parseInt(countResult.rows[0].count, 10);

      // Sorting
      const allowedSortCols: Record<string, string> = {
        name: 'ci.name',
        display_name: 'ci.display_name',
        status: 'ci.status',
        environment: 'ci.environment',
        class_display_name: 'cc.display_name',
        managed_by_name: 'u.display_name',
        assigned_to_name: 'ua.display_name',
        supported_by_name: 'ag.name',
        location: 'l.name',
        external_id_1: 'ci.external_id_1',
        external_id_2: 'ci.external_id_2',
        created_at: 'ci.created_at',
        updated_at: 'ci.updated_at',
      };
      const sortCol = allowedSortCols[req.query.sort_by as string];
      const sortDir = req.query.sort_dir === 'desc' ? 'DESC' : 'ASC';
      const orderSortCol = sortCol || 'ci.name';
      const orderClause = `ORDER BY ${orderSortCol} ${sortDir} NULLS LAST, ci.id ${sortDir}`;

      idx++;
      params.push(limit);
      idx++;
      params.push(offset);

      const result = await client.query(
        `SELECT ci.*, l.name AS location, l.id AS location_id, l.name AS location_name,
                cc.display_name AS class_display_name, cc.icon AS class_icon,
                u.display_name AS managed_by_name,
                ua.display_name AS assigned_to_name,
                ag.name AS supported_by_name
         FROM configuration_items ci
         JOIN ci_classes cc ON cc.id = ci.class_id
         LEFT JOIN users u ON u.id = ci.managed_by
         LEFT JOIN users ua ON ua.id = ci.assigned_to
         LEFT JOIN assignment_groups ag ON ag.id = ci.supported_by
         LEFT JOIN locations l ON l.id = ci.location_id
         ${whereClause}
         ${orderClause}
         LIMIT $${idx - 1} OFFSET $${idx}`,
        params,
      );

      res.json({
        items: result.rows,
        pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      });
    } catch (err) {
      next(err);
    }
  },
);

// ─── GET /api/cmdb/items/nav ─── (prev/next navigation)
router.get('/items/nav', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const currentId = req.query.current as string;
    if (!currentId) {
      res.json({ prev_id: null, next_id: null });
      return;
    }

    const conditions: string[] = [];
    const params: unknown[] = [];
    let idx = 0;

    idx = applyCiVisibilityFilter(req, conditions, params, idx);

    if (req.query.class_id) {
      idx++;
      conditions.push(`ci.class_id = $${idx}`);
      params.push(req.query.class_id);
    }
    if (req.query.status) {
      idx++;
      conditions.push(`ci.status = $${idx}`);
      params.push(req.query.status);
    }
    if (req.query.environment) {
      idx++;
      conditions.push(`ci.environment = $${idx}`);
      params.push(req.query.environment);
    }
    if (req.query.search) {
      idx++;
      conditions.push(`(ci.name ILIKE $${idx} OR ci.display_name ILIKE $${idx})`);
      params.push(`%${req.query.search}%`);
    }

    const cfMap: Record<string, string> = {
      name: 'ci.name', display_name: 'ci.display_name',
      status: 'ci.status::text', environment: 'ci.environment',
      class_display_name: 'cc.display_name',
      managed_by_name: 'u.display_name',
      assigned_to_name: 'ua.display_name',
      supported_by_name: 'ag.name',
      location: 'l.name',
    };
    for (const [qKey, qVal] of Object.entries(req.query)) {
      if (typeof qKey === 'string' && qKey.startsWith('cf.') && typeof qVal === 'string' && qVal) {
        const col = cfMap[qKey.slice(3)];
        if (col) {
          idx++;
          conditions.push(`${col} ILIKE $${idx}`);
          params.push(`${qVal}%`);
        }
      }
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const allowedSortCols: Record<string, string> = {
      name: 'ci.name', display_name: 'ci.display_name',
      status: 'ci.status', environment: 'ci.environment',
      class_display_name: 'cc.display_name',
      managed_by_name: 'u.display_name',
      assigned_to_name: 'ua.display_name',
      supported_by_name: 'ag.name',
      location: 'l.name',
      created_at: 'ci.created_at', updated_at: 'ci.updated_at',
    };
    const sortCol = allowedSortCols[req.query.sort_by as string] || 'ci.name';
    const sortDir = req.query.sort_dir === 'desc' ? 'DESC' : 'ASC';
    const fromSql = `FROM configuration_items ci
       JOIN ci_classes cc ON cc.id = ci.class_id
       LEFT JOIN users u ON u.id = ci.managed_by
       LEFT JOIN users ua ON ua.id = ci.assigned_to
       LEFT JOIN assignment_groups ag ON ag.id = ci.supported_by
       LEFT JOIN locations l ON l.id = ci.location_id`;
    const idClause = whereClause ? `${whereClause} AND ci.id = $${params.length + 1}` : `WHERE ci.id = $${params.length + 1}`;
    const current = await client.query(
      `SELECT (${sortCol} IS NULL) AS sort_is_null, ci.id ${fromSql} ${idClause}`,
      [...params, currentId],
    );
    if (current.rows.length === 0) {
      res.json({ prev_id: null, next_id: null });
      return;
    }
    const idParam = `$${params.length + 1}`;
    const clauses = keysetNeighborClauses(
      sortCol,
      'ci.id',
      sortDir,
      currentSortValueSql(sortCol, fromSql, 'ci.id', idParam),
      idParam,
      Boolean(current.rows[0].sort_is_null),
    );
    const neighborWhere = whereClause ? `${whereClause} AND` : 'WHERE';
    const neighborParams = [...params, currentId];
    const [prev, next] = await Promise.all([
      client.query(`SELECT ci.id ${fromSql} ${neighborWhere} ${clauses.prevWhere} ${clauses.prevOrder} LIMIT 1`, neighborParams),
      client.query(`SELECT ci.id ${fromSql} ${neighborWhere} ${clauses.nextWhere} ${clauses.nextOrder} LIMIT 1`, neighborParams),
    ]);

    res.json({
      prev_id: prev.rows[0]?.id ?? null,
      next_id: next.rows[0]?.id ?? null,
    });
  } catch (err) {
    next(err);
  }
});

// ─── POST /api/cmdb/items ───
router.post(
  '/items',
  requireRole('admin', 'configuration_manager'),
  validateBody(createCISchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const client = getRequestClient(req);
      const {
        class_id, name, display_name, status, environment,
        attributes, managed_by, assigned_to, supported_by, location_id, notes,
        external_id_1, external_id_2, is_active,
      } = req.body;

      const created = await db.withTransaction(client, async (tx) => {
        const result = await tx.query(
          `INSERT INTO configuration_items (
            tenant_id, class_id, name, display_name, status, environment,
            attributes, managed_by, assigned_to, supported_by, location_id, notes,
            external_id_1, external_id_2, is_active
          ) VALUES (
            current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14
          ) RETURNING *`,
          [
            class_id, name, display_name || name, status, environment,
            JSON.stringify(attributes), managed_by || null, assigned_to || null,
            supported_by || null, location_id || null, notes || null,
            external_id_1 || null, external_id_2 || null, is_active ?? true,
          ],
        );

        // Record creation in history
        await tx.query(
          `INSERT INTO ci_history (tenant_id, ci_id, changed_by, change_type, new_value)
           VALUES (current_tenant_id(), $1, $2, 'create', $3)`,
          [result.rows[0].id, req.user!.id, JSON.stringify(result.rows[0])],
        );

        await upsertCustomFields(tx, 'configuration_item', String(result.rows[0].id), req.body.custom_fields ?? {}, 'create');
        return result.rows[0];
      });

      res.status(201).json({
        ...created,
        custom_fields: await loadCustomFieldsMap(client, 'configuration_item', String(created.id)),
      });
    } catch (err) {
      next(err);
    }
  },
);

// ─── GET /api/cmdb/work-overlay ───
router.get('/work-overlay', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const ciIds = parseUuidList(req.query.ci_ids);
    const visible: string[] = [];
    for (const ciId of ciIds) {
      try {
        await assertCiAccess(req, ciId);
        visible.push(ciId);
      } catch (err) {
        if (err instanceof AppError && (err.statusCode === 403 || err.statusCode === 404)) {
          continue;
        }
        throw err;
      }
    }
    const items = visible.length > 0 ? await loadWorkOverlay(client, req, visible) : [];
    res.json({ items });
  } catch (err) {
    next(err);
  }
});

// ─── GET /api/cmdb/items/:id ───
router.get('/items/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const result = await client.query(
      `SELECT ci.*, l.name AS location, l.id AS location_id, l.name AS location_name,
              cc.display_name AS class_display_name, cc.icon AS class_icon,
              cc.attributes AS class_attributes, cc.name AS class_name,
              u.display_name AS managed_by_name,
              ua.display_name AS assigned_to_name,
              ag.name AS supported_by_name,
              svc.id AS linked_service_id, svc.name AS linked_service_name
       FROM configuration_items ci
       JOIN ci_classes cc ON cc.id = ci.class_id
       LEFT JOIN users u ON u.id = ci.managed_by
       LEFT JOIN users ua ON ua.id = ci.assigned_to
       LEFT JOIN assignment_groups ag ON ag.id = ci.supported_by
       LEFT JOIN locations l ON l.id = ci.location_id
       LEFT JOIN services svc ON svc.cmdb_ci_id = ci.id
       WHERE ci.id = $1`,
      [req.params.id],
    );

    if (result.rows.length === 0) {
      throw NotFound('Configuration item not found');
    }

    const ci = result.rows[0];
    if (
      !hasConfigurationRole(req)
      && ci.managed_by !== req.user!.id
      && ci.assigned_to !== req.user!.id
    ) {
      throw Forbidden('Insufficient permissions');
    }

    // Get relationships
    const relsOut = await client.query(
      `SELECT r.*, ci.name AS target_name, ci.display_name AS target_display_name,
              ci.status AS target_status, cc.name AS target_class_name,
              cc.display_name AS target_class_display_name
       FROM ci_relationships r
       JOIN configuration_items ci ON ci.id = r.target_ci_id
       JOIN ci_classes cc ON cc.id = ci.class_id
       WHERE r.source_ci_id = $1`,
      [req.params.id],
    );

    const relsIn = await client.query(
      `SELECT r.*, ci.name AS source_name, ci.display_name AS source_display_name,
              ci.status AS source_status, cc.name AS source_class_name,
              cc.display_name AS source_class_display_name
       FROM ci_relationships r
       JOIN configuration_items ci ON ci.id = r.source_ci_id
       JOIN ci_classes cc ON cc.id = ci.class_id
       WHERE r.target_ci_id = $1`,
      [req.params.id],
    );

    res.json({
      ...result.rows[0],
      custom_fields: await loadCustomFieldsMap(client, 'configuration_item', String(req.params.id)),
      relationships: {
        outgoing: relsOut.rows,
        incoming: relsIn.rows,
      },
    });
  } catch (err) {
    next(err);
  }
});

// ─── PATCH /api/cmdb/items/:id ───
router.patch(
  '/items/:id',
  requireRole('admin', 'configuration_manager'),
  validateBody(updateCISchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const client = getRequestClient(req);
      const ciId = req.params.id;

      const existing = await client.query('SELECT * FROM configuration_items WHERE id = $1', [ciId]);
      if (existing.rows.length === 0) {
        throw NotFound('Configuration item not found');
      }

      const current = existing.rows[0];
      const updates = { ...req.body };

      if (updates.attributes) {
        updates.attributes = JSON.stringify(updates.attributes);
      }

      const ALLOWED_CI_COLUMNS = new Set([
        'class_id',
        'name',
        'display_name',
        'status',
        'environment',
        'attributes',
        'managed_by',
        'assigned_to',
        'supported_by',
        'location_id',
        'notes',
        'external_id_1',
        'external_id_2',
        'is_active',
      ]);

      const setClauses: string[] = [];
      const params: unknown[] = [];
      let idx = 0;

      for (const [key, value] of Object.entries(updates)) {
        if (!ALLOWED_CI_COLUMNS.has(key)) continue;
        idx++;
        setClauses.push(`${key} = $${idx}`);
        params.push(value);
      }

      if (req.body.custom_fields !== undefined) {
        await upsertCustomFields(client, 'configuration_item', String(ciId), req.body.custom_fields, 'update');
      }

      if (setClauses.length === 0) {
        res.json({
          ...current,
          custom_fields: await loadCustomFieldsMap(client, 'configuration_item', String(ciId)),
        });
        return;
      }

      idx++;
      params.push(ciId);

      const updated = await db.withTransaction(client, async (tx) => {
        const result = await tx.query(
          `UPDATE configuration_items SET ${setClauses.join(', ')} WHERE id = $${idx} RETURNING *`,
          params,
        );

        // Record changes in history
        for (const [key, value] of Object.entries(req.body)) {
          const oldValue = (current as Record<string, unknown>)[key];
          if (JSON.stringify(oldValue) !== JSON.stringify(value)) {
            await tx.query(
              `INSERT INTO ci_history (tenant_id, ci_id, changed_by, change_type, field_name, old_value, new_value)
               VALUES (current_tenant_id(), $1, $2, 'update', $3, $4, $5)`,
              [ciId, req.user!.id, key, JSON.stringify(oldValue), JSON.stringify(value)],
            );
          }
        }

        return result.rows[0];
      });

      res.json({
        ...updated,
        custom_fields: await loadCustomFieldsMap(client, 'configuration_item', String(ciId)),
      });
    } catch (err) {
      next(err);
    }
  },
);

// ─── GET /api/cmdb/items/:id/history ───
router.get('/items/:id/history', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const ciId = String(req.params.id);
    await assertCiAccess(req, ciId);
    const client = getRequestClient(req);
    const rawPage = Number(req.query.page ?? 1);
    const rawLimit = Number(req.query.limit ?? 100);
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.trunc(rawPage) : 1;
    const limit = Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(Math.trunc(rawLimit), 500) : 100;
    const offset = (page - 1) * limit;
    const [result, countRes] = await Promise.all([
      client.query(
        `SELECT h.*, u.display_name AS changed_by_name
         FROM ci_history h
         JOIN users u ON u.id = h.changed_by
         WHERE h.ci_id = $1
         ORDER BY h.created_at DESC
         LIMIT $2 OFFSET $3`,
        [ciId, limit, offset],
      ),
      client.query<{ total: number }>(
        'SELECT COUNT(*)::int AS total FROM ci_history WHERE ci_id = $1',
        [ciId],
      ),
    ]);
    const total = countRes.rows[0]?.total ?? result.rows.length;
    res.json({
      history: result.rows,
      pagination: {
        page,
        limit,
        total,
        total_pages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (err) {
    next(err);
  }
});

// ─── GET /api/cmdb/items/:id/impact ───
router.get('/items/:id/impact', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const ciId = String(req.params.id);
    await assertCiAccess(req, ciId);
    const client = getRequestClient(req);
    const parsedDepth = parseInt((req.query.depth as string) || '5', 10);
    const depth = Number.isFinite(parsedDepth) ? Math.min(Math.max(parsedDepth, 1), 50) : 5;

    const result = await client.query(
      'SELECT * FROM cmdb_impact_analysis($1, $2)',
      [ciId, depth],
    );

    res.json({
      source_ci_id: ciId,
      depth,
      impacted_items: result.rows,
      total: result.rows.length,
    });
  } catch (err) {
    next(err);
  }
});

// ════════════════════════════════════════
// RELATIONSHIPS
// ════════════════════════════════════════

// ─── GET /api/cmdb/relationships ───
router.get('/relationships', async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!hasConfigurationRole(req)) {
      throw Forbidden('Insufficient permissions');
    }
    const client = getRequestClient(req);
    const rawPage = Number(req.query.page ?? 1);
    const rawLimit = Number(req.query.limit ?? 200);
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.trunc(rawPage) : 1;
    const limit = Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(Math.trunc(rawLimit), 1000) : 200;
    const offset = (page - 1) * limit;
    const [result, countRes] = await Promise.all([
      client.query(
        `SELECT r.*,
                s.name AS source_name, s.display_name AS source_display_name,
                t.name AS target_name, t.display_name AS target_display_name
         FROM ci_relationships r
         JOIN configuration_items s ON s.id = r.source_ci_id
         JOIN configuration_items t ON t.id = r.target_ci_id
         ORDER BY r.created_at DESC
         LIMIT $1 OFFSET $2`,
        [limit, offset],
      ),
      client.query<{ total: number }>('SELECT COUNT(*)::int AS total FROM ci_relationships'),
    ]);
    const total = countRes.rows[0]?.total ?? result.rows.length;
    res.json({
      relationships: result.rows,
      pagination: {
        page,
        limit,
        total,
        total_pages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (err) {
    next(err);
  }
});

// ─── POST /api/cmdb/relationships ───
router.post(
  '/relationships',
  requireRole('admin', 'configuration_manager'),
  validateBody(createCIRelationshipSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const client = getRequestClient(req);
      const { source_ci_id, target_ci_id, relationship_type, notes } = req.body;

      // Prevent self-referencing
      if (source_ci_id === target_ci_id) {
        throw Conflict('A CI cannot have a relationship with itself');
      }

      const rel = await db.withTransaction(client, async (tx) => {
        const result = await tx.query(
          `INSERT INTO ci_relationships (
            tenant_id, source_ci_id, target_ci_id, relationship_type, notes
          ) VALUES (
            current_tenant_id(), $1, $2, $3, $4
          ) RETURNING *`,
          [source_ci_id, target_ci_id, relationship_type, notes || null],
        );

        const createdRel = result.rows[0];
        const targetName = (await tx.query('SELECT name FROM configuration_items WHERE id = $1', [target_ci_id])).rows[0]?.name || target_ci_id;
        const sourceName = (await tx.query('SELECT name FROM configuration_items WHERE id = $1', [source_ci_id])).rows[0]?.name || source_ci_id;

        await tx.query(
          `INSERT INTO ci_history (tenant_id, ci_id, changed_by, change_type, field_name, new_value)
           VALUES (current_tenant_id(), $1, $2, 'update', 'relationship_added', $3)`,
          [source_ci_id, req.user!.id, `${relationship_type} → ${targetName}`],
        );
        await tx.query(
          `INSERT INTO ci_history (tenant_id, ci_id, changed_by, change_type, field_name, new_value)
           VALUES (current_tenant_id(), $1, $2, 'update', 'relationship_added', $3)`,
          [target_ci_id, req.user!.id, `${sourceName} → ${relationship_type}`],
        );

        return createdRel;
      });

      res.status(201).json(rel);
    } catch (err) {
      // Handle unique constraint violation
      if (typeof err === 'object' && err !== null && 'code' in err && (err as { code?: string }).code === '23505') {
        next(Conflict('This relationship already exists'));
        return;
      }
      next(err);
    }
  },
);

// ─── DELETE /api/cmdb/relationships/:id ───
router.delete('/relationships/:id', requireRole('admin', 'configuration_manager'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const rel = await db.withTransaction(client, async (tx) => {
      const result = await tx.query(
        'DELETE FROM ci_relationships WHERE id = $1 RETURNING *',
        [req.params.id],
      );

      if (result.rows.length === 0) {
        throw NotFound('Relationship not found');
      }

      const deletedRel = result.rows[0];
      const targetName = (await tx.query('SELECT name FROM configuration_items WHERE id = $1', [deletedRel.target_ci_id])).rows[0]?.name || deletedRel.target_ci_id;
      const sourceName = (await tx.query('SELECT name FROM configuration_items WHERE id = $1', [deletedRel.source_ci_id])).rows[0]?.name || deletedRel.source_ci_id;

      await tx.query(
        `INSERT INTO ci_history (tenant_id, ci_id, changed_by, change_type, field_name, old_value)
         VALUES (current_tenant_id(), $1, $2, 'update', 'relationship_removed', $3)`,
        [deletedRel.source_ci_id, req.user!.id, `${deletedRel.relationship_type} → ${targetName}`],
      );
      await tx.query(
        `INSERT INTO ci_history (tenant_id, ci_id, changed_by, change_type, field_name, old_value)
         VALUES (current_tenant_id(), $1, $2, 'update', 'relationship_removed', $3)`,
        [deletedRel.target_ci_id, req.user!.id, `${sourceName} → ${deletedRel.relationship_type}`],
      );

      return deletedRel;
    });

    res.json({ deleted: true, relationship: rel });
  } catch (err) {
    next(err);
  }
});

export default router;
