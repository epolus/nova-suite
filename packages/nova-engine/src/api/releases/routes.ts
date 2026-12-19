/* SPDX-License-Identifier: AGPL-3.0-only */
import { Router, Request, Response, NextFunction } from 'express';
import { AppError, NotFound } from '../../middleware/errorHandler';
import { authenticate, getRequestClient, releaseTenantClient, setTenantRLS } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { RELEASE_UPDATE_COLUMNS, createReleaseSchema, updateReleaseSchema } from '../../domain/schemas';
import { parameterizedSet } from '../../data/parameterized-set';
import { hasChangeRole, isAdminRole, isFulfillerRole } from '../roles';

const router = Router();
router.use(authenticate, setTenantRLS, releaseTenantClient);

function canReadRelease(req: Request): boolean {
  return isAdminRole(req) || hasChangeRole(req) || isFulfillerRole(req);
}

function canManageRelease(req: Request): boolean {
  return isAdminRole(req) || hasChangeRole(req);
}

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!canReadRelease(req)) throw new AppError(403, 'Insufficient permissions');
    const client = getRequestClient(req);
    const conditions = ['r.tenant_id = current_tenant_id()'];
    const params: unknown[] = [];
    let idx = 1;
    if (req.query.owner_me === 'true') {
      conditions.push(`r.owner_user_id = $${idx++}`);
      params.push(req.user!.id);
    }
    if (typeof req.query.status === 'string' && req.query.status) {
      conditions.push(`r.status = $${idx++}`);
      params.push(req.query.status);
    } else if (req.query.open === 'true' || req.query.owner_me === 'true') {
      conditions.push(`r.status IN ('planned', 'in_progress')`);
    }
    if (typeof req.query.search === 'string' && req.query.search.trim()) {
      conditions.push(`(r.number ILIKE $${idx} OR r.title ILIKE $${idx})`);
      params.push(`%${req.query.search.trim()}%`);
      idx++;
    }
    const where = `WHERE ${conditions.join(' AND ')}`;
    const page = Number(req.query.page) || 0;
    const limit = Number(req.query.limit) || 0;
    const select = `SELECT r.*, u.display_name AS owner_name, c.number AS change_number, c.title AS change_title
       FROM releases r
       LEFT JOIN users u ON u.id = r.owner_user_id
       LEFT JOIN changes c ON c.id = r.change_id
       ${where}`;
    if (page > 0 && limit > 0) {
      const count = await client.query(`SELECT count(*)::int AS total FROM releases r ${where}`, params);
      const total = Number(count.rows[0]?.total || 0);
      const offset = (page - 1) * limit;
      const rows = await client.query(
        `${select}
         ORDER BY r.planned_start ASC NULLS LAST, r.updated_at DESC
         LIMIT $${idx} OFFSET $${idx + 1}`,
        [...params, limit, offset],
      );
      res.json({
        releases: rows.rows,
        pagination: { page, limit, total, pages: Math.ceil(total / limit) || 1 },
      });
      return;
    }
    const rows = await client.query(
      `${select}
       ORDER BY r.planned_start DESC NULLS LAST, r.updated_at DESC`,
      params,
    );
    res.json({ releases: rows.rows });
  } catch (err) {
    next(err);
  }
});

router.post('/', validateBody(createReleaseSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!canManageRelease(req)) throw new AppError(403, 'Insufficient permissions');
    const b = req.body || {};
    if (!b.title) throw new AppError(400, 'title is required');
    const client = getRequestClient(req);
    const seq = await client.query(`SELECT nextval('change_number_seq') AS n`);
    const number = b.number || `REL${String(seq.rows[0].n).padStart(7, '0')}`;
    const created = await client.query(
      `INSERT INTO releases (
         tenant_id, number, title, description, status, release_type, risk_level,
         planned_start, planned_end, deployed_at, owner_user_id, change_id, validation_notes, rollback_plan
       ) VALUES (
         current_tenant_id(), $1, $2, $3, COALESCE($4, 'planned'), COALESCE($5, 'minor'), COALESCE($6, 'medium'),
         $7, $8, $9, $10, $11, $12, $13
       ) RETURNING *`,
      [
        number,
        b.title,
        b.description || null,
        b.status || null,
        b.release_type || null,
        b.risk_level || null,
        b.planned_start || null,
        b.planned_end || null,
        b.deployed_at || null,
        b.owner_user_id || req.user!.id,
        b.change_id || null,
        b.validation_notes || null,
        b.rollback_plan || null,
      ],
    );
    res.status(201).json(created.rows[0]);
  } catch (err) {
    next(err);
  }
});

router.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!canReadRelease(req)) throw new AppError(403, 'Insufficient permissions');
    const client = getRequestClient(req);
    const row = await client.query(
      `SELECT r.*, u.display_name AS owner_name, c.number AS change_number, c.title AS change_title
       FROM releases r
       LEFT JOIN users u ON u.id = r.owner_user_id
       LEFT JOIN changes c ON c.id = r.change_id
       WHERE r.tenant_id = current_tenant_id() AND r.id = $1`,
      [req.params.id],
    );
    if (row.rows.length === 0) throw NotFound('Release not found');
    res.json(row.rows[0]);
  } catch (err) {
    next(err);
  }
});

router.patch('/:id', validateBody(updateReleaseSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!canManageRelease(req)) throw new AppError(403, 'Insufficient permissions');
    const patch = parameterizedSet(RELEASE_UPDATE_COLUMNS, req.body || {});
    if (!patch) return void res.json({ success: true });
    const vals = [...patch.values, req.params.id];
    const client = getRequestClient(req);
    const updated = await client.query(
      `UPDATE releases
       SET ${patch.sets.join(', ')}
       WHERE tenant_id = current_tenant_id()
         AND id = $${patch.sets.length + 1}
       RETURNING *`,
      vals,
    );
    if (updated.rows.length === 0) throw NotFound('Release not found');
    res.json(updated.rows[0]);
  } catch (err) {
    next(err);
  }
});

export default router;
