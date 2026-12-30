/* SPDX-License-Identifier: AGPL-3.0-only */
// ─── Nova Suite – Admin: Services ───

import { Router, Request, Response, NextFunction } from 'express';
import type { PoolClient } from 'pg';
import { AppError } from '../../middleware/errorHandler';
import { getRequestClient } from '../../middleware/auth';
import {
  assertBusinessServiceCi,
  createBusinessServiceCi,
  optionalUuid,
} from '../../domain/cmdb-service-map';

const router = Router();

const SERVICE_SELECT = `
  SELECT s.id, s.name, s.description, s.assignment_group_id, s.cmdb_ci_id, s.is_active,
         s.created_at, s.updated_at,
         ci.name AS cmdb_ci_name, ci.display_name AS cmdb_ci_display_name,
         cc.display_name AS cmdb_ci_class
    FROM services s
    LEFT JOIN configuration_items ci ON ci.id = s.cmdb_ci_id
    LEFT JOIN ci_classes cc ON cc.id = ci.class_id
`;

function pgCode(err: unknown): string | undefined {
  return typeof err === 'object' && err && 'code' in err ? String((err as { code: string }).code) : undefined;
}

async function resolveCmdbCiId(
  client: PoolClient,
  tenantId: string,
  body: Record<string, unknown>,
  serviceName: string,
): Promise<string | null | undefined> {
  const createCi = body.create_cmdb_ci === true || body.create_cmdb_ci === 'true';
  if (createCi) {
    return createBusinessServiceCi(client, tenantId, serviceName, serviceName);
  }
  if (body.cmdb_ci_id === undefined) return undefined;
  const ciId = optionalUuid(body.cmdb_ci_id);
  if (!ciId) return null;
  await assertBusinessServiceCi(client, tenantId, ciId);
  return ciId;
}

// ════════════════════════════════════════════
// SERVICES (IT/Business services)
// ════════════════════════════════════════════

router.get('/services', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const tenantId = req.user!.tenant_id;
    const client = getRequestClient(req);
    const result = await client.query(
      `${SERVICE_SELECT} WHERE s.tenant_id = $1 ORDER BY s.name`,
      [tenantId],
    );
    res.json({ services: result.rows });
  } catch (err) { next(err); }
});

router.post('/services', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const tenantId = req.user!.tenant_id;
    const client = getRequestClient(req);
    const { name, description, assignment_group_id } = req.body;
    if (!name) throw new AppError(400, 'name is required');
    const cmdbCiId = await resolveCmdbCiId(client, tenantId, req.body, String(name));
    const row = await client.query<{ id: string }>(
      `INSERT INTO services (tenant_id, name, description, assignment_group_id, cmdb_ci_id)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [tenantId, name, description || null, assignment_group_id || null, cmdbCiId ?? null],
    );
    res.status(201).json(row.rows[0]);
  } catch (err) {
    if (pgCode(err) === '23505') {
      next(new AppError(409, 'That CMDB service is already linked to another operational service'));
      return;
    }
    next(err);
  }
});

router.patch('/services/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const tenantId = req.user!.tenant_id;
    const client = getRequestClient(req);
    const { name, description, is_active, assignment_group_id } = req.body;
    const existing = await client.query<{ name: string }>(
      'SELECT name FROM services WHERE id = $1 AND tenant_id = $2',
      [req.params.id, tenantId],
    );
    if (!existing.rows[0]) throw new AppError(404, 'Service not found');
    const cmdbCiId = await resolveCmdbCiId(client, tenantId, req.body, String(name ?? existing.rows[0].name));
    const sets: string[] = [];
    const vals: unknown[] = [];
    let i = 1;
    if (name !== undefined) { sets.push(`name = $${i++}`); vals.push(name); }
    if (description !== undefined) { sets.push(`description = $${i++}`); vals.push(description || null); }
    if (is_active !== undefined) { sets.push(`is_active = $${i++}`); vals.push(is_active); }
    if (assignment_group_id !== undefined) { sets.push(`assignment_group_id = $${i++}`); vals.push(assignment_group_id || null); }
    if (cmdbCiId !== undefined) { sets.push(`cmdb_ci_id = $${i++}`); vals.push(cmdbCiId); }
    if (sets.length === 0) { res.json({ success: true }); return; }
    vals.push(req.params.id, tenantId);
    await client.query(`UPDATE services SET ${sets.join(', ')} WHERE id = $${i++} AND tenant_id = $${i}`, vals);
    res.json({ success: true });
  } catch (err) {
    if (pgCode(err) === '23505') {
      next(new AppError(409, 'That CMDB service is already linked to another operational service'));
      return;
    }
    next(err);
  }
});

export default router;
