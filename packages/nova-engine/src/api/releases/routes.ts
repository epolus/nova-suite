/* SPDX-License-Identifier: AGPL-3.0-only */
import { Router, Request, Response, NextFunction } from 'express';
import { AppError, NotFound } from '../../middleware/errorHandler';
import { authenticate, getRequestClient, releaseTenantClient, setTenantRLS } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { RELEASE_UPDATE_COLUMNS, createReleaseSchema, updateReleaseSchema } from '../../domain/schemas';
import { uuidSchema } from '@nova-suite/shared/schemas';
import { parameterizedSet } from '../../data/parameterized-set';
import { hasChangeRole, isAdminRole, isFulfillerRole } from '../roles';
import { loadCustomFieldsMap, upsertCustomFields } from '../../domain/custom-fields';
import { sqlSortDirection } from '../../domain/list-query';
import { z } from 'zod';

const router = Router();
router.use(authenticate, setTenantRLS, releaseTenantClient);

const RELEASE_SORT_COLUMNS: Record<string, string> = {
  number: 'r.number',
  title: 'r.title',
  status: 'r.status',
  release_type: 'r.release_type',
  risk_level: 'r.risk_level',
  owner_name: 'u.display_name',
  planned_start: 'r.planned_start',
  planned_end: 'r.planned_end',
  updated_at: 'r.updated_at',
};

const linkChangeSchema = z.object({ change_id: uuidSchema });
const linkCiSchema = z.object({ ci_id: uuidSchema });
const environmentSchema = z.object({
  name: z.string().min(1).max(120),
  status: z.enum(['planned', 'in_progress', 'deployed', 'failed', 'rolled_back']).optional(),
  deployed_at: z.string().max(64).nullable().optional(),
  notes: z.string().max(5000).nullable().optional(),
  sort_order: z.number().int().optional(),
});
const environmentUpdateSchema = environmentSchema.partial();

function canReadRelease(req: Request): boolean {
  return isAdminRole(req) || hasChangeRole(req) || isFulfillerRole(req);
}

function canManageRelease(req: Request): boolean {
  return isAdminRole(req) || hasChangeRole(req);
}

async function loadReleaseDetail(client: ReturnType<typeof getRequestClient>, id: string) {
  const row = await client.query(
    `SELECT r.*, u.display_name AS owner_name, c.number AS change_number, c.title AS change_title
     FROM releases r
     LEFT JOIN users u ON u.id = r.owner_user_id
     LEFT JOIN changes c ON c.id = r.change_id
     WHERE r.tenant_id = current_tenant_id() AND r.id = $1`,
    [id],
  );
  if (row.rows.length === 0) throw NotFound('Release not found');
  const [changes, cis, environments, custom_fields] = await Promise.all([
    client.query(
      `SELECT rc.change_id, c.number, c.title, c.status
       FROM release_changes rc
       JOIN changes c ON c.id = rc.change_id
       WHERE rc.release_id = $1
       ORDER BY c.number`,
      [id],
    ),
    client.query(
      `SELECT rc.ci_id, ci.name, ci.display_name, ci.status
       FROM release_cis rc
       JOIN configuration_items ci ON ci.id = rc.ci_id
       WHERE rc.release_id = $1
       ORDER BY ci.name`,
      [id],
    ),
    client.query(
      `SELECT id, name, status, deployed_at, notes, sort_order
       FROM release_environments
       WHERE release_id = $1
       ORDER BY sort_order, name`,
      [id],
    ),
    loadCustomFieldsMap(client, 'release', id),
  ]);
  return {
    ...row.rows[0],
    changes: changes.rows,
    cis: cis.rows,
    environments: environments.rows,
    custom_fields,
  };
}

async function syncPrimaryChange(client: ReturnType<typeof getRequestClient>, releaseId: string) {
  const linked = await client.query(
    `SELECT change_id FROM release_changes WHERE release_id = $1 ORDER BY created_at ASC LIMIT 1`,
    [releaseId],
  );
  await client.query(
    `UPDATE releases SET change_id = $2 WHERE id = $1`,
    [releaseId, linked.rows[0]?.change_id ?? null],
  );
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
      conditions.push(`(r.number ILIKE $${idx} OR r.title ILIKE $${idx} OR r.release_type ILIKE $${idx} OR COALESCE(u.display_name, '') ILIKE $${idx})`);
      params.push(`%${req.query.search.trim()}%`);
      idx++;
    }
    const cfMap: Record<string, string> = {
      number: 'r.number',
      title: 'r.title',
      status: 'r.status',
      release_type: 'r.release_type',
      owner_name: 'u.display_name',
    };
    for (const [qKey, qVal] of Object.entries(req.query)) {
      if (typeof qKey === 'string' && qKey.startsWith('cf.') && typeof qVal === 'string' && qVal) {
        const col = cfMap[qKey.slice(3)];
        if (col) {
          conditions.push(`${col} ILIKE $${idx++}`);
          params.push(`${qVal}%`);
        }
      }
    }
    const where = `WHERE ${conditions.join(' AND ')}`;
    const page = Number(req.query.page) || 0;
    const limit = Number(req.query.limit) || 0;
    const sortBy = typeof req.query.sort_by === 'string' && RELEASE_SORT_COLUMNS[req.query.sort_by]
      ? RELEASE_SORT_COLUMNS[req.query.sort_by]
      : 'r.planned_start';
    const sortDir = sqlSortDirection(req.query.sort_dir || (page > 0 ? 'asc' : 'desc'));
    const select = `SELECT r.*, u.display_name AS owner_name, c.number AS change_number, c.title AS change_title
       FROM releases r
       LEFT JOIN users u ON u.id = r.owner_user_id
       LEFT JOIN changes c ON c.id = r.change_id
       ${where}`;
    if (page > 0 && limit > 0) {
      const count = await client.query(
        `SELECT count(*)::int AS total
         FROM releases r
         LEFT JOIN users u ON u.id = r.owner_user_id
         ${where}`,
        params,
      );
      const total = Number(count.rows[0]?.total || 0);
      const offset = (page - 1) * limit;
      const rows = await client.query(
        `${select}
         ORDER BY ${sortBy} ${sortDir} NULLS LAST, r.updated_at DESC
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
       ORDER BY ${sortBy} ${sortDir} NULLS LAST, r.updated_at DESC`,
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
    const release = created.rows[0];
    if (b.change_id) {
      await client.query(
        `INSERT INTO release_changes (tenant_id, release_id, change_id)
         VALUES (current_tenant_id(), $1, $2)
         ON CONFLICT DO NOTHING`,
        [release.id, b.change_id],
      );
    }
    await upsertCustomFields(client, 'release', String(release.id), b.custom_fields ?? {}, 'create');
    res.status(201).json(await loadReleaseDetail(client, String(release.id)));
  } catch (err) {
    next(err);
  }
});

router.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!canReadRelease(req)) throw new AppError(403, 'Insufficient permissions');
    const client = getRequestClient(req);
    res.json(await loadReleaseDetail(client, String(req.params.id)));
  } catch (err) {
    next(err);
  }
});

router.patch('/:id', validateBody(updateReleaseSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!canManageRelease(req)) throw new AppError(403, 'Insufficient permissions');
    const client = getRequestClient(req);
    const existing = await client.query(
      `SELECT id, status FROM releases WHERE tenant_id = current_tenant_id() AND id = $1`,
      [req.params.id],
    );
    if (existing.rows.length === 0) throw NotFound('Release not found');
    if (req.body?.custom_fields !== undefined) {
      await upsertCustomFields(client, 'release', String(req.params.id), req.body.custom_fields, 'update');
    }
    if (String(req.body?.status || '') === 'deployed') {
      await upsertCustomFields(client, 'release', String(req.params.id), undefined, 'resolve');
    }
    const patch = parameterizedSet(RELEASE_UPDATE_COLUMNS, req.body || {});
    if (patch) {
      const vals = [...patch.values, req.params.id];
      const updated = await client.query(
        `UPDATE releases
         SET ${patch.sets.join(', ')}
         WHERE tenant_id = current_tenant_id()
           AND id = $${patch.sets.length + 1}
         RETURNING id`,
        vals,
      );
      if (updated.rows.length === 0) throw NotFound('Release not found');
    }
    if (req.body?.change_id) {
      await client.query(
        `INSERT INTO release_changes (tenant_id, release_id, change_id)
         VALUES (current_tenant_id(), $1, $2)
         ON CONFLICT DO NOTHING`,
        [req.params.id, req.body.change_id],
      );
    }
    res.json(await loadReleaseDetail(client, String(req.params.id)));
  } catch (err) {
    next(err);
  }
});

router.post('/:id/changes', validateBody(linkChangeSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!canManageRelease(req)) throw new AppError(403, 'Insufficient permissions');
    const client = getRequestClient(req);
    const release = await client.query(`SELECT id FROM releases WHERE id = $1`, [req.params.id]);
    if (release.rows.length === 0) throw NotFound('Release not found');
    const change = await client.query(`SELECT id FROM changes WHERE id = $1`, [req.body.change_id]);
    if (change.rows.length === 0) throw NotFound('Change not found');
    await client.query(
      `INSERT INTO release_changes (tenant_id, release_id, change_id)
       VALUES (current_tenant_id(), $1, $2)
       ON CONFLICT DO NOTHING`,
      [req.params.id, req.body.change_id],
    );
    await syncPrimaryChange(client, String(req.params.id));
    res.status(201).json(await loadReleaseDetail(client, String(req.params.id)));
  } catch (err) {
    next(err);
  }
});

router.delete('/:id/changes/:changeId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!canManageRelease(req)) throw new AppError(403, 'Insufficient permissions');
    const client = getRequestClient(req);
    const deleted = await client.query(
      `DELETE FROM release_changes WHERE release_id = $1 AND change_id = $2 RETURNING change_id`,
      [req.params.id, req.params.changeId],
    );
    if (deleted.rows.length === 0) throw NotFound('Linked change not found');
    await syncPrimaryChange(client, String(req.params.id));
    res.json(await loadReleaseDetail(client, String(req.params.id)));
  } catch (err) {
    next(err);
  }
});

router.post('/:id/cis', validateBody(linkCiSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!canManageRelease(req)) throw new AppError(403, 'Insufficient permissions');
    const client = getRequestClient(req);
    const release = await client.query(`SELECT id FROM releases WHERE id = $1`, [req.params.id]);
    if (release.rows.length === 0) throw NotFound('Release not found');
    const ci = await client.query(`SELECT id FROM configuration_items WHERE id = $1`, [req.body.ci_id]);
    if (ci.rows.length === 0) throw NotFound('Configuration item not found');
    await client.query(
      `INSERT INTO release_cis (tenant_id, release_id, ci_id)
       VALUES (current_tenant_id(), $1, $2)
       ON CONFLICT DO NOTHING`,
      [req.params.id, req.body.ci_id],
    );
    res.status(201).json(await loadReleaseDetail(client, String(req.params.id)));
  } catch (err) {
    next(err);
  }
});

router.delete('/:id/cis/:ciId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!canManageRelease(req)) throw new AppError(403, 'Insufficient permissions');
    const client = getRequestClient(req);
    const deleted = await client.query(
      `DELETE FROM release_cis WHERE release_id = $1 AND ci_id = $2 RETURNING ci_id`,
      [req.params.id, req.params.ciId],
    );
    if (deleted.rows.length === 0) throw NotFound('Linked configuration item not found');
    res.json(await loadReleaseDetail(client, String(req.params.id)));
  } catch (err) {
    next(err);
  }
});

router.post('/:id/environments', validateBody(environmentSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!canManageRelease(req)) throw new AppError(403, 'Insufficient permissions');
    const client = getRequestClient(req);
    const release = await client.query(`SELECT id FROM releases WHERE id = $1`, [req.params.id]);
    if (release.rows.length === 0) throw NotFound('Release not found');
    await client.query(
      `INSERT INTO release_environments (tenant_id, release_id, name, status, deployed_at, notes, sort_order)
       VALUES (current_tenant_id(), $1, $2, COALESCE($3, 'planned'), $4, $5, COALESCE($6, 0))`,
      [
        req.params.id,
        req.body.name,
        req.body.status || null,
        req.body.deployed_at || null,
        req.body.notes || null,
        req.body.sort_order ?? 0,
      ],
    );
    res.status(201).json(await loadReleaseDetail(client, String(req.params.id)));
  } catch (err) {
    next(err);
  }
});

router.patch('/:id/environments/:envId', validateBody(environmentUpdateSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!canManageRelease(req)) throw new AppError(403, 'Insufficient permissions');
    const client = getRequestClient(req);
    const sets: string[] = [];
    const vals: unknown[] = [];
    let i = 1;
    for (const key of ['name', 'status', 'deployed_at', 'notes', 'sort_order'] as const) {
      if (req.body[key] !== undefined) {
        sets.push(`${key} = $${i++}`);
        vals.push(req.body[key]);
      }
    }
    if (sets.length === 0) {
      res.json(await loadReleaseDetail(client, String(req.params.id)));
      return;
    }
    vals.push(req.params.envId, req.params.id);
    const updated = await client.query(
      `UPDATE release_environments
       SET ${sets.join(', ')}
       WHERE id = $${i++} AND release_id = $${i}
       RETURNING id`,
      vals,
    );
    if (updated.rows.length === 0) throw NotFound('Release environment not found');
    res.json(await loadReleaseDetail(client, String(req.params.id)));
  } catch (err) {
    next(err);
  }
});

router.delete('/:id/environments/:envId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!canManageRelease(req)) throw new AppError(403, 'Insufficient permissions');
    const client = getRequestClient(req);
    const deleted = await client.query(
      `DELETE FROM release_environments WHERE id = $1 AND release_id = $2 RETURNING id`,
      [req.params.envId, req.params.id],
    );
    if (deleted.rows.length === 0) throw NotFound('Release environment not found');
    res.json(await loadReleaseDetail(client, String(req.params.id)));
  } catch (err) {
    next(err);
  }
});

export default router;
