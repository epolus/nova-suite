/* SPDX-License-Identifier: AGPL-3.0-only */
import { Router, Request, Response, NextFunction } from 'express';
import { authenticate, getRequestClient, releaseTenantClient, setTenantRLS } from '../../middleware/auth';
import { AppError, BadRequest, NotFound } from '../../middleware/errorHandler';
import { appendPrefixColumnFilters, paginationMeta, sqlSortDirection } from '../../domain/list-query';
import { hasChangeRole, hasProblemRole, isAdminRole } from '../roles';

const router = Router();
router.use(authenticate, setTenantRLS, releaseTenantClient);

function canManageItam(req: Request): boolean {
  return isAdminRole(req) || hasChangeRole(req) || hasProblemRole(req);
}

function requireManage(req: Request): void {
  if (!canManageItam(req)) throw new AppError(403, 'Insufficient permissions');
}

function bodyRecord(req: Request): Record<string, unknown> {
  return (req.body && typeof req.body === 'object') ? req.body as Record<string, unknown> : {};
}

function hasField(body: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(body, key);
}

function textOrNull(value: unknown): string | null {
  if (value == null) return null;
  const text = String(value).trim();
  return text || null;
}

function parsePaging(req: Request): { page: number; limit: number; paged: boolean } {
  const paged = req.query.page != null;
  const rawPage = Number(req.query.page ?? 1);
  const rawLimit = Number(req.query.limit ?? 20);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.trunc(rawPage) : 1;
  const limit = Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(Math.trunc(rawLimit), 100) : 20;
  return { page, limit, paged };
}

router.get('/suppliers', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const params: unknown[] = [];
    const conditions = ['tenant_id = current_tenant_id()'];
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    if (search) {
      params.push(`%${search}%`);
      conditions.push(`(name ILIKE $${params.length} OR COALESCE(contact_email, '') ILIKE $${params.length} OR COALESCE(phone, '') ILIKE $${params.length})`);
    }
    appendPrefixColumnFilters(
      req.query as Record<string, unknown>,
      { name: 'name', contact_email: 'contact_email', phone: 'phone' },
      conditions,
      params,
      params.length + 1,
    );
    const fromSql = `FROM suppliers WHERE ${conditions.join(' AND ')}`;
    const sortMap: Record<string, string> = {
      name: 'name',
      contact_email: 'contact_email',
      phone: 'phone',
      is_active: 'is_active',
      updated_at: 'updated_at',
    };
    const sortCol = sortMap[String(req.query.sort_by || '')] || 'name';
    const sortDir = req.query.sort_by ? sqlSortDirection(req.query.sort_dir) : 'ASC';
    const { page, limit, paged } = parsePaging(req);
    if (!paged) {
      const rows = await client.query(`SELECT * ${fromSql} ORDER BY ${sortCol} ${sortDir}`, params);
      res.json({ suppliers: rows.rows });
      return;
    }
    const countRes = await client.query(`SELECT count(*)::int AS count ${fromSql}`, params);
    const total = Number(countRes.rows[0]?.count || 0);
    const listParams = [...params, limit, (page - 1) * limit];
    const rows = await client.query(
      `SELECT * ${fromSql} ORDER BY ${sortCol} ${sortDir} LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams,
    );
    res.json({ suppliers: rows.rows, pagination: paginationMeta(page, limit, total) });
  } catch (err) { next(err); }
});

router.post('/suppliers', async (req: Request, res: Response, next: NextFunction) => {
  try {
    requireManage(req);
    const name = String(req.body?.name || '').trim();
    if (!name) throw BadRequest('name is required');
    const client = getRequestClient(req);
    const created = await client.query(
      `INSERT INTO suppliers (tenant_id, name, contact_email, phone, website, notes, is_active)
       VALUES (current_tenant_id(), $1, $2, $3, $4, $5, COALESCE($6, true))
       RETURNING *`,
      [
        name,
        req.body?.contact_email || null,
        req.body?.phone || null,
        req.body?.website || null,
        req.body?.notes || null,
        req.body?.is_active,
      ],
    );
    res.status(201).json(created.rows[0]);
  } catch (err) { next(err); }
});

router.get('/suppliers/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const row = await client.query(
      `SELECT * FROM suppliers WHERE id = $1 AND tenant_id = current_tenant_id()`,
      [req.params.id],
    );
    if (!row.rows[0]) throw NotFound('Supplier not found');
    const contracts = await client.query(
      `SELECT id, number, name, status, end_date FROM supplier_contracts
       WHERE tenant_id = current_tenant_id() AND supplier_id = $1
       ORDER BY number`,
      [req.params.id],
    );
    res.json({ ...row.rows[0], contracts: contracts.rows });
  } catch (err) { next(err); }
});

router.patch('/suppliers/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    requireManage(req);
    const body = bodyRecord(req);
    const client = getRequestClient(req);
    const current = await client.query(
      `SELECT * FROM suppliers WHERE id = $1 AND tenant_id = current_tenant_id()`,
      [req.params.id],
    );
    if (!current.rows[0]) throw NotFound('Supplier not found');
    const row = current.rows[0];
    const name = hasField(body, 'name') ? String(body.name || '').trim() : row.name;
    if (!name) throw BadRequest('name is required');
    const updated = await client.query(
      `UPDATE suppliers SET
         name = $2,
         contact_email = $3,
         phone = $4,
         website = $5,
         notes = $6,
         is_active = $7,
         updated_at = now()
       WHERE id = $1 AND tenant_id = current_tenant_id()
       RETURNING *`,
      [
        req.params.id,
        name,
        hasField(body, 'contact_email') ? textOrNull(body.contact_email) : row.contact_email,
        hasField(body, 'phone') ? textOrNull(body.phone) : row.phone,
        hasField(body, 'website') ? textOrNull(body.website) : row.website,
        hasField(body, 'notes') ? textOrNull(body.notes) : row.notes,
        hasField(body, 'is_active') ? Boolean(body.is_active) : row.is_active,
      ],
    );
    res.json(updated.rows[0]);
  } catch (err) { next(err); }
});

router.get('/contracts', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const params: unknown[] = [];
    const conditions = ['c.tenant_id = current_tenant_id()'];
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    if (search) {
      params.push(`%${search}%`);
      conditions.push(`(
        c.number ILIKE $${params.length}
        OR c.name ILIKE $${params.length}
        OR s.name ILIKE $${params.length}
        OR c.status ILIKE $${params.length}
        OR c.contract_type ILIKE $${params.length}
      )`);
    }
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    if (status) {
      params.push(status);
      conditions.push(`c.status = $${params.length}`);
    }
    appendPrefixColumnFilters(
      req.query as Record<string, unknown>,
      {
        number: 'c.number',
        name: 'c.name',
        supplier_name: 's.name',
        status: 'c.status',
        contract_type: 'c.contract_type',
      },
      conditions,
      params,
      params.length + 1,
    );
    const fromSql = `FROM supplier_contracts c
       JOIN suppliers s ON s.id = c.supplier_id
       WHERE ${conditions.join(' AND ')}`;
    const sortMap: Record<string, string> = {
      number: 'c.number',
      name: 'c.name',
      supplier_name: 's.name',
      status: 'c.status',
      contract_type: 'c.contract_type',
      start_date: 'c.start_date',
      end_date: 'c.end_date',
      updated_at: 'c.updated_at',
    };
    const sortCol = sortMap[String(req.query.sort_by || '')] || 'c.end_date';
    const sortDir = req.query.sort_by ? sqlSortDirection(req.query.sort_dir) : 'ASC';
    const { page, limit, paged } = parsePaging(req);
    if (!paged) {
      const rows = await client.query(
        `SELECT c.*, s.name AS supplier_name ${fromSql} ORDER BY ${sortCol} ${sortDir} NULLS LAST, c.number`,
        params,
      );
      res.json({ contracts: rows.rows });
      return;
    }
    const countRes = await client.query(`SELECT count(*)::int AS count ${fromSql}`, params);
    const total = Number(countRes.rows[0]?.count || 0);
    const listParams = [...params, limit, (page - 1) * limit];
    const rows = await client.query(
      `SELECT c.*, s.name AS supplier_name ${fromSql}
       ORDER BY ${sortCol} ${sortDir} NULLS LAST, c.number
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams,
    );
    res.json({ contracts: rows.rows, pagination: paginationMeta(page, limit, total) });
  } catch (err) { next(err); }
});

router.post('/contracts', async (req: Request, res: Response, next: NextFunction) => {
  try {
    requireManage(req);
    const supplierId = String(req.body?.supplier_id || '').trim();
    const number = String(req.body?.number || '').trim();
    const name = String(req.body?.name || '').trim();
    if (!supplierId || !number || !name) throw BadRequest('supplier_id, number, and name are required');
    const client = getRequestClient(req);
    const created = await client.query(
      `INSERT INTO supplier_contracts (
         tenant_id, supplier_id, number, name, contract_type, status,
         start_date, end_date, cost, currency, notes
       ) VALUES (
         current_tenant_id(), $1, $2, $3, COALESCE($4, 'support'), COALESCE($5, 'active'),
         $6, $7, $8, COALESCE($9, 'USD'), $10
       ) RETURNING *`,
      [
        supplierId,
        number,
        name,
        req.body?.contract_type || null,
        req.body?.status || null,
        req.body?.start_date || null,
        req.body?.end_date || null,
        req.body?.cost ?? null,
        req.body?.currency || null,
        req.body?.notes || null,
      ],
    );
    res.status(201).json(created.rows[0]);
  } catch (err) { next(err); }
});

router.get('/contracts/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const row = await client.query(
      `SELECT c.*, s.name AS supplier_name
       FROM supplier_contracts c
       JOIN suppliers s ON s.id = c.supplier_id
       WHERE c.id = $1 AND c.tenant_id = current_tenant_id()`,
      [req.params.id],
    );
    if (!row.rows[0]) throw NotFound('Contract not found');
    const assets = await client.query(
      `SELECT id, asset_tag, name, status FROM assets
       WHERE tenant_id = current_tenant_id() AND contract_id = $1
       ORDER BY asset_tag`,
      [req.params.id],
    );
    res.json({ ...row.rows[0], assets: assets.rows });
  } catch (err) { next(err); }
});

router.patch('/contracts/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    requireManage(req);
    const body = bodyRecord(req);
    const client = getRequestClient(req);
    const current = await client.query(
      `SELECT * FROM supplier_contracts WHERE id = $1 AND tenant_id = current_tenant_id()`,
      [req.params.id],
    );
    if (!current.rows[0]) throw NotFound('Contract not found');
    const row = current.rows[0];
    const supplierId = hasField(body, 'supplier_id') ? String(body.supplier_id || '').trim() : row.supplier_id;
    const number = hasField(body, 'number') ? String(body.number || '').trim() : row.number;
    const name = hasField(body, 'name') ? String(body.name || '').trim() : row.name;
    if (!supplierId || !number || !name) throw BadRequest('supplier_id, number, and name are required');
    const cost = hasField(body, 'cost')
      ? (body.cost == null || body.cost === '' ? null : Number(body.cost))
      : row.cost;
    if (cost != null && !Number.isFinite(cost)) throw BadRequest('cost must be a number');
    const updated = await client.query(
      `UPDATE supplier_contracts SET
         supplier_id = $2,
         number = $3,
         name = $4,
         contract_type = $5,
         status = $6,
         start_date = $7,
         end_date = $8,
         cost = $9,
         currency = $10,
         notes = $11,
         updated_at = now()
       WHERE id = $1 AND tenant_id = current_tenant_id()
       RETURNING *`,
      [
        req.params.id,
        supplierId,
        number,
        name,
        hasField(body, 'contract_type') ? String(body.contract_type || 'support') : row.contract_type,
        hasField(body, 'status') ? String(body.status || 'active') : row.status,
        hasField(body, 'start_date') ? textOrNull(body.start_date) : row.start_date,
        hasField(body, 'end_date') ? textOrNull(body.end_date) : row.end_date,
        cost,
        hasField(body, 'currency') ? (textOrNull(body.currency) || 'USD') : row.currency,
        hasField(body, 'notes') ? textOrNull(body.notes) : row.notes,
      ],
    );
    res.json(updated.rows[0]);
  } catch (err) { next(err); }
});

router.get('/products', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const rows = await client.query(
      `SELECT * FROM software_products
       WHERE tenant_id = current_tenant_id()
       ORDER BY name, version`,
    );
    res.json({ products: rows.rows });
  } catch (err) { next(err); }
});

router.post('/products', async (req: Request, res: Response, next: NextFunction) => {
  try {
    requireManage(req);
    const name = String(req.body?.name || '').trim();
    if (!name) throw BadRequest('name is required');
    const client = getRequestClient(req);
    const created = await client.query(
      `INSERT INTO software_products (tenant_id, name, publisher, version, category, notes)
       VALUES (current_tenant_id(), $1, $2, COALESCE($3, ''), $4, $5)
       RETURNING *`,
      [name, req.body?.publisher || null, req.body?.version ?? '', req.body?.category || null, req.body?.notes || null],
    );
    res.status(201).json(created.rows[0]);
  } catch (err) { next(err); }
});

router.get('/entitlements', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const params: unknown[] = [];
    const conditions = ['e.tenant_id = current_tenant_id()'];
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    if (search) {
      params.push(`%${search}%`);
      conditions.push(`(
        p.name ILIKE $${params.length}
        OR COALESCE(p.publisher, '') ILIKE $${params.length}
        OR COALESCE(c.number, '') ILIKE $${params.length}
        OR e.license_type ILIKE $${params.length}
      )`);
    }
    appendPrefixColumnFilters(
      req.query as Record<string, unknown>,
      {
        product_name: 'p.name',
        product_publisher: 'p.publisher',
        contract_number: 'c.number',
        license_type: 'e.license_type',
      },
      conditions,
      params,
      params.length + 1,
    );
    const fromSql = `FROM software_entitlements e
       JOIN software_products p ON p.id = e.product_id
       LEFT JOIN supplier_contracts c ON c.id = e.contract_id
       WHERE ${conditions.join(' AND ')}`;
    const sortMap: Record<string, string> = {
      product_name: 'p.name',
      license_type: 'e.license_type',
      seats_purchased: 'e.seats_purchased',
      seats_used: 'seats_used',
      contract_number: 'c.number',
      expires_at: 'e.expires_at',
      updated_at: 'e.updated_at',
    };
    const sortCol = sortMap[String(req.query.sort_by || '')] || 'p.name';
    const sortDir = req.query.sort_by ? sqlSortDirection(req.query.sort_dir) : 'ASC';
    const selectSql = `SELECT e.*,
              p.name AS product_name,
              p.publisher AS product_publisher,
              p.version AS product_version,
              c.number AS contract_number,
              (
                SELECT COUNT(*)::int FROM software_entitlement_assignments a
                WHERE a.entitlement_id = e.id AND a.tenant_id = e.tenant_id
              ) AS seats_used`;
    const { page, limit, paged } = parsePaging(req);
    if (!paged) {
      const rows = await client.query(
        `${selectSql} ${fromSql} ORDER BY ${sortCol} ${sortDir} NULLS LAST, p.name`,
        params,
      );
      res.json({ entitlements: rows.rows });
      return;
    }
    const countRes = await client.query(`SELECT count(*)::int AS count ${fromSql}`, params);
    const total = Number(countRes.rows[0]?.count || 0);
    const listParams = [...params, limit, (page - 1) * limit];
    const rows = await client.query(
      `${selectSql} ${fromSql}
       ORDER BY ${sortCol} ${sortDir} NULLS LAST, p.name
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams,
    );
    res.json({ entitlements: rows.rows, pagination: paginationMeta(page, limit, total) });
  } catch (err) { next(err); }
});

router.post('/entitlements', async (req: Request, res: Response, next: NextFunction) => {
  try {
    requireManage(req);
    let productId = String(req.body?.product_id || '').trim();
    const productName = String(req.body?.product_name || '').trim();
    const client = getRequestClient(req);
    if (!productId && productName) {
      const existing = await client.query(
        `SELECT id FROM software_products
         WHERE tenant_id = current_tenant_id() AND lower(name) = lower($1)
           AND version = COALESCE($2, '')
         LIMIT 1`,
        [productName, req.body?.product_version || ''],
      );
      if (existing.rows[0]?.id) {
        productId = existing.rows[0].id;
      } else {
        const createdProduct = await client.query(
          `INSERT INTO software_products (tenant_id, name, publisher, version, category)
           VALUES (current_tenant_id(), $1, $2, COALESCE($3, ''), $4)
           RETURNING id`,
          [productName, req.body?.publisher || null, req.body?.product_version || '', req.body?.category || null],
        );
        productId = createdProduct.rows[0].id;
      }
    }
    if (!productId) throw BadRequest('product_id or product_name is required');
    const seats = Number(req.body?.seats_purchased ?? 1);
    if (!Number.isInteger(seats) || seats < 0) throw BadRequest('seats_purchased must be a non-negative integer');
    const created = await client.query(
      `INSERT INTO software_entitlements (
         tenant_id, product_id, contract_id, license_type, seats_purchased, expires_at, notes
       ) VALUES (
         current_tenant_id(), $1, $2, COALESCE($3, 'subscription'), $4, $5, $6
       ) RETURNING *`,
      [
        productId,
        req.body?.contract_id || null,
        req.body?.license_type || null,
        seats,
        req.body?.expires_at || null,
        req.body?.notes || null,
      ],
    );
    res.status(201).json(created.rows[0]);
  } catch (err) { next(err); }
});

router.get('/entitlements/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const row = await client.query(
      `SELECT e.*, p.name AS product_name, p.publisher AS product_publisher, p.version AS product_version,
              c.number AS contract_number
       FROM software_entitlements e
       JOIN software_products p ON p.id = e.product_id
       LEFT JOIN supplier_contracts c ON c.id = e.contract_id
       WHERE e.id = $1 AND e.tenant_id = current_tenant_id()`,
      [req.params.id],
    );
    if (!row.rows[0]) throw NotFound('Entitlement not found');
    const assignments = await client.query(
      `SELECT a.*, u.display_name AS user_name, ast.asset_tag, ast.name AS asset_name
       FROM software_entitlement_assignments a
       LEFT JOIN users u ON u.id = a.user_id
       LEFT JOIN assets ast ON ast.id = a.asset_id
       WHERE a.entitlement_id = $1 AND a.tenant_id = current_tenant_id()
       ORDER BY a.assigned_at DESC`,
      [req.params.id],
    );
    res.json({ ...row.rows[0], assignments: assignments.rows, seats_used: assignments.rows.length });
  } catch (err) { next(err); }
});

router.patch('/entitlements/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    requireManage(req);
    const body = bodyRecord(req);
    const client = getRequestClient(req);
    const current = await client.query(
      `SELECT * FROM software_entitlements WHERE id = $1 AND tenant_id = current_tenant_id()`,
      [req.params.id],
    );
    if (!current.rows[0]) throw NotFound('Entitlement not found');
    const row = current.rows[0];
    const seats = hasField(body, 'seats_purchased') ? Number(body.seats_purchased) : row.seats_purchased;
    if (!Number.isInteger(seats) || seats < 0) throw BadRequest('seats_purchased must be a non-negative integer');
    const updated = await client.query(
      `UPDATE software_entitlements SET
         product_id = $2,
         contract_id = $3,
         license_type = $4,
         seats_purchased = $5,
         expires_at = $6,
         notes = $7,
         updated_at = now()
       WHERE id = $1 AND tenant_id = current_tenant_id()
       RETURNING *`,
      [
        req.params.id,
        hasField(body, 'product_id') ? String(body.product_id || row.product_id) : row.product_id,
        hasField(body, 'contract_id') ? (textOrNull(body.contract_id)) : row.contract_id,
        hasField(body, 'license_type') ? String(body.license_type || 'subscription') : row.license_type,
        seats,
        hasField(body, 'expires_at') ? textOrNull(body.expires_at) : row.expires_at,
        hasField(body, 'notes') ? textOrNull(body.notes) : row.notes,
      ],
    );
    res.json(updated.rows[0]);
  } catch (err) { next(err); }
});

router.post('/entitlements/:id/assign', async (req: Request, res: Response, next: NextFunction) => {
  try {
    requireManage(req);
    const userId = req.body?.user_id || null;
    const assetId = req.body?.asset_id || null;
    if (!userId && !assetId) throw BadRequest('user_id or asset_id is required');
    const client = getRequestClient(req);
    const entitlement = await client.query(
      `SELECT seats_purchased FROM software_entitlements
       WHERE id = $1 AND tenant_id = current_tenant_id()`,
      [req.params.id],
    );
    if (!entitlement.rows[0]) throw NotFound('Entitlement not found');
    const used = await client.query(
      `SELECT COUNT(*)::int AS count FROM software_entitlement_assignments
       WHERE entitlement_id = $1 AND tenant_id = current_tenant_id()`,
      [req.params.id],
    );
    if (used.rows[0].count >= entitlement.rows[0].seats_purchased) {
      throw BadRequest('No remaining seats on this entitlement');
    }
    const created = await client.query(
      `INSERT INTO software_entitlement_assignments (tenant_id, entitlement_id, user_id, asset_id, notes)
       VALUES (current_tenant_id(), $1, $2, $3, $4)
       RETURNING *`,
      [req.params.id, userId, assetId, req.body?.notes || null],
    );
    res.status(201).json(created.rows[0]);
  } catch (err) { next(err); }
});

router.post('/entitlements/:id/unassign', async (req: Request, res: Response, next: NextFunction) => {
  try {
    requireManage(req);
    const assignmentId = String(req.body?.assignment_id || '').trim();
    if (!assignmentId) throw BadRequest('assignment_id is required');
    const client = getRequestClient(req);
    const deleted = await client.query(
      `DELETE FROM software_entitlement_assignments
       WHERE id = $1 AND entitlement_id = $2 AND tenant_id = current_tenant_id()
       RETURNING id`,
      [assignmentId, req.params.id],
    );
    if (!deleted.rows[0]) throw NotFound('Assignment not found');
    res.json({ success: true });
  } catch (err) { next(err); }
});

export default router;
