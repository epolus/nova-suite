/* SPDX-License-Identifier: AGPL-3.0-only */
import { Router, Request, Response, NextFunction } from 'express';
import { getRequestClient } from '../../middleware/auth';
import { AppError } from '../../middleware/errorHandler';
import { isIncidentOpenedVia } from '../../domain/incidents/opened-via';

const router = Router();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function optionalUuid(value: unknown, field: string): string | null {
  if (value == null || value === '') return null;
  const text = String(value);
  if (!UUID.test(text)) throw new AppError(400, `${field} must be a UUID`);
  return text;
}

function optionalImpactUrgency(value: unknown, field: string): string | null {
  if (value == null || value === '') return null;
  const text = String(value);
  if (!['low', 'medium', 'high'].includes(text)) throw new AppError(400, `Invalid ${field}`);
  return text;
}

function optionalOpenedVia(value: unknown): string | null {
  if (value == null || value === '') return null;
  if (!isIncidentOpenedVia(value)) throw new AppError(400, 'Invalid opened_via');
  return value;
}

function templatePayload(body: Record<string, unknown>, requireName: boolean) {
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (requireName && !name) throw new AppError(400, 'name is required');
  return {
    name: name || null,
    title: typeof body.title === 'string' ? body.title.trim() || null : body.title == null ? null : String(body.title),
    description: typeof body.description === 'string' ? body.description.trim() || null : body.description == null ? null : String(body.description),
    impact: optionalImpactUrgency(body.impact, 'impact'),
    urgency: optionalImpactUrgency(body.urgency, 'urgency'),
    category_id: optionalUuid(body.category_id, 'category_id'),
    service_id: optionalUuid(body.service_id, 'service_id'),
    configuration_item_id: optionalUuid(body.configuration_item_id, 'configuration_item_id'),
    assignment_group_id: optionalUuid(body.assignment_group_id, 'assignment_group_id'),
    opened_via: optionalOpenedVia(body.opened_via),
    is_active: body.is_active == null ? true : Boolean(body.is_active),
  };
}

router.get('/priority-matrix', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const rows = await client.query(
      `SELECT impact, urgency, priority FROM priority_matrix ORDER BY impact, urgency`,
    );
    res.json({ matrix: rows.rows });
  } catch (err) { next(err); }
});

router.put('/priority-matrix', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const entries = Array.isArray(req.body?.matrix) ? req.body.matrix : [];
    for (const entry of entries) {
      const impact = String(entry.impact ?? '');
      const urgency = String(entry.urgency ?? '');
      const priority = Number(entry.priority);
      if (!['low', 'medium', 'high'].includes(impact) || !['low', 'medium', 'high'].includes(urgency)) {
        throw new AppError(400, 'Invalid impact or urgency');
      }
      if (!Number.isInteger(priority) || priority < 1 || priority > 5) {
        throw new AppError(400, 'Priority must be 1-5');
      }
      await client.query(
        `INSERT INTO priority_matrix (impact, urgency, priority)
         VALUES ($1, $2, $3)
         ON CONFLICT (impact, urgency) DO UPDATE SET priority = EXCLUDED.priority`,
        [impact, urgency, priority],
      );
    }
    const rows = await client.query(
      `SELECT impact, urgency, priority FROM priority_matrix ORDER BY impact, urgency`,
    );
    res.json({ matrix: rows.rows });
  } catch (err) { next(err); }
});

router.get('/incident-assignment-rules', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const rows = await client.query(
      `SELECT * FROM incident_assignment_rules ORDER BY sort_order, name`,
    );
    res.json({ rules: rows.rows });
  } catch (err) { next(err); }
});

router.post('/incident-assignment-rules', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const b = req.body || {};
    if (!b.name || !b.assignment_group_id) throw new AppError(400, 'name and assignment_group_id are required');
    const row = await client.query(
      `INSERT INTO incident_assignment_rules (
         tenant_id, name, sort_order, is_active, condition_category_id, condition_service_id,
         condition_ci_id, condition_company_id, condition_priority, condition_opened_via,
         assignment_group_id, assigned_to
       ) VALUES (
         current_tenant_id(), $1, $2, COALESCE($3, true), $4, $5, $6, $7, $8, $9, $10, $11
       ) RETURNING *`,
      [
        b.name, b.sort_order ?? 100, b.is_active, b.condition_category_id || null,
        b.condition_service_id || null, b.condition_ci_id || null, b.condition_company_id || null,
        b.condition_priority ?? null, b.condition_opened_via || null, b.assignment_group_id,
        b.assigned_to || null,
      ],
    );
    res.status(201).json(row.rows[0]);
  } catch (err) { next(err); }
});

router.patch('/incident-assignment-rules/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const b = req.body || {};
    const row = await client.query(
      `UPDATE incident_assignment_rules SET
         name = COALESCE($2, name),
         sort_order = COALESCE($3, sort_order),
         is_active = COALESCE($4, is_active),
         assignment_group_id = COALESCE($5, assignment_group_id),
         updated_at = now()
       WHERE id = $1 RETURNING *`,
      [req.params.id, b.name ?? null, b.sort_order ?? null, b.is_active ?? null, b.assignment_group_id ?? null],
    );
    res.json(row.rows[0]);
  } catch (err) { next(err); }
});

router.delete('/incident-assignment-rules/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    await client.query(`DELETE FROM incident_assignment_rules WHERE id = $1`, [req.params.id]);
    res.json({ success: true });
  } catch (err) { next(err); }
});

router.get('/incident-templates', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const rows = await client.query(`SELECT * FROM incident_templates ORDER BY name`);
    res.json({ templates: rows.rows });
  } catch (err) { next(err); }
});

router.post('/incident-templates', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const b = templatePayload(req.body || {}, true);
    try {
      const row = await client.query(
        `INSERT INTO incident_templates (
           tenant_id, name, title, description, impact, urgency, category_id, service_id,
           configuration_item_id, assignment_group_id, opened_via, is_active
         ) VALUES (
           current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11
         ) RETURNING *`,
        [
          b.name, b.title, b.description, b.impact, b.urgency,
          b.category_id, b.service_id, b.configuration_item_id,
          b.assignment_group_id, b.opened_via, b.is_active,
        ],
      );
      res.status(201).json(row.rows[0]);
    } catch (err: unknown) {
      if ((err as { code?: string })?.code === '23505') {
        throw new AppError(409, 'A template with this name already exists');
      }
      throw err;
    }
  } catch (err) { next(err); }
});

router.patch('/incident-templates/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    if (!UUID.test(String(req.params.id))) throw new AppError(400, 'Invalid template id');
    const b = templatePayload(req.body || {}, true);
    try {
      const row = await client.query(
        `UPDATE incident_templates SET
           name = $2,
           title = $3,
           description = $4,
           impact = $5,
           urgency = $6,
           category_id = $7,
           service_id = $8,
           configuration_item_id = $9,
           assignment_group_id = $10,
           opened_via = $11,
           is_active = $12,
           updated_at = now()
         WHERE id = $1
         RETURNING *`,
        [
          req.params.id, b.name, b.title, b.description, b.impact, b.urgency,
          b.category_id, b.service_id, b.configuration_item_id,
          b.assignment_group_id, b.opened_via, b.is_active,
        ],
      );
      if (!row.rows[0]) throw new AppError(404, 'Template not found');
      res.json(row.rows[0]);
    } catch (err: unknown) {
      if ((err as { code?: string })?.code === '23505') {
        throw new AppError(409, 'A template with this name already exists');
      }
      throw err;
    }
  } catch (err) { next(err); }
});

router.delete('/incident-templates/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const deleted = await client.query(
      `DELETE FROM incident_templates WHERE id = $1 RETURNING id`,
      [req.params.id],
    );
    if (!deleted.rows[0]) throw new AppError(404, 'Template not found');
    res.json({ success: true });
  } catch (err) { next(err); }
});

router.get('/incident-settings', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const row = await client.query(`SELECT * FROM incident_settings WHERE tenant_id = current_tenant_id()`);
    res.json(row.rows[0] || {
      strike_count: 3, strike_wait_days: 1, inactivity_hours: 48, auto_close_days: 7,
    });
  } catch (err) { next(err); }
});

router.put('/incident-settings', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const b = req.body || {};
    const row = await client.query(
      `INSERT INTO incident_settings (tenant_id, strike_count, strike_wait_days, inactivity_hours, auto_close_days)
       VALUES (current_tenant_id(), $1, $2, $3, $4)
       ON CONFLICT (tenant_id) DO UPDATE SET
         strike_count = EXCLUDED.strike_count,
         strike_wait_days = EXCLUDED.strike_wait_days,
         inactivity_hours = EXCLUDED.inactivity_hours,
         auto_close_days = EXCLUDED.auto_close_days,
         updated_at = now()
       RETURNING *`,
      [b.strike_count ?? 3, b.strike_wait_days ?? 1, b.inactivity_hours ?? 48, b.auto_close_days ?? 7],
    );
    res.json(row.rows[0]);
  } catch (err) { next(err); }
});

router.get('/major-incident-trigger-rules', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const rows = await client.query(`SELECT * FROM major_incident_trigger_rules ORDER BY sort_order, name`);
    res.json({ rules: rows.rows });
  } catch (err) { next(err); }
});

router.post('/major-incident-trigger-rules', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const b = req.body || {};
    if (!b.name) throw new AppError(400, 'name is required');
    const row = await client.query(
      `INSERT INTO major_incident_trigger_rules (
         tenant_id, name, sort_order, condition_priority, condition_impact,
         condition_service_id, min_child_count, action
       ) VALUES (current_tenant_id(), $1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [
        b.name, b.sort_order ?? 100, b.condition_priority ?? null, b.condition_impact || null,
        b.condition_service_id || null, b.min_child_count ?? null, b.action || 'propose',
      ],
    );
    res.status(201).json(row.rows[0]);
  } catch (err) { next(err); }
});

export default router;
