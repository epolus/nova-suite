/* SPDX-License-Identifier: AGPL-3.0-only */
import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { authenticate, requireRole, setTenantRLS, releaseTenantClient, getRequestClient } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { recordAuditEvent } from '../../audit/events';
import { db } from '../../data/db';
import { getClientIp } from '../../middleware/client-ip';
import { AppError } from '../../middleware/errorHandler';

const router = Router();
router.use(authenticate, requireRole('platform_admin'), setTenantRLS, releaseTenantClient);

const provisionSchema = z.object({
  name: z.string().trim().min(1).max(120),
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{0,62}$/),
  host: z.string().trim().toLowerCase().max(253).optional(),
});

const providerSchema = z.object({
  kind: z.enum(['oidc', 'smtp', 'ai']),
  config: z.record(z.string(), z.unknown()),
});

router.get('/tenants', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const result = await client.query('SELECT * FROM platform_list_tenants()');
    res.json({ tenants: result.rows });
  } catch (err) {
    next(err);
  }
});

router.post('/tenants', validateBody(provisionSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const created = await client.query<{ platform_provision_tenant: string }>(
      'SELECT platform_provision_tenant($1, $2, $3) AS platform_provision_tenant',
      [req.body.name, req.body.slug, req.body.host ?? ''],
    );
    const tenantId = created.rows[0]?.platform_provision_tenant;
    await recordAuditEvent({
      tenantId: req.user!.tenant_id,
      actorUserId: req.user!.id,
      category: 'platform',
      action: 'tenant.provision',
      entityType: 'tenant',
      entityId: tenantId,
      clientIp: getClientIp(req),
      metadata: { slug: req.body.slug },
    });
    res.status(201).json({ id: tenantId, slug: req.body.slug, status: 'active' });
  } catch (err) {
    next(err);
  }
});

router.post('/tenants/:id/suspend', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    await client.query('SELECT platform_set_tenant_status($1::uuid, $2)', [req.params.id, 'suspended']);
    await recordAuditEvent({
      tenantId: req.user!.tenant_id,
      actorUserId: req.user!.id,
      category: 'platform',
      action: 'tenant.suspend',
      entityType: 'tenant',
      entityId: String(req.params.id),
      clientIp: getClientIp(req),
    });
    res.json({ id: req.params.id, status: 'suspended' });
  } catch (err) {
    next(err);
  }
});

router.post('/tenants/:id/offboard', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    await client.query('SELECT platform_set_tenant_status($1::uuid, $2)', [req.params.id, 'offboarded']);
    await recordAuditEvent({
      tenantId: req.user!.tenant_id,
      actorUserId: req.user!.id,
      category: 'platform',
      action: 'tenant.offboard',
      entityType: 'tenant',
      entityId: String(req.params.id),
      clientIp: getClientIp(req),
    });
    res.json({ id: req.params.id, status: 'offboarded' });
  } catch (err) {
    next(err);
  }
});

router.get('/tenants/:id/export', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const tenantId = String(req.params.id);
    const payload = await db.withTenantContext(tenantId, req.user!.id, 'platform_admin', async (client) => {
      const users = await client.query(
        `SELECT id, email, display_name, is_active, created_at FROM users WHERE tenant_id = $1 ORDER BY email`,
        [tenantId],
      );
      const incidents = await client.query(
        `SELECT id, number, title, status, created_at FROM incidents WHERE tenant_id = $1 ORDER BY created_at`,
        [tenantId],
      );
      return { users: users.rows, incidents: incidents.rows };
    });
    await recordAuditEvent({
      tenantId: req.user!.tenant_id,
      actorUserId: req.user!.id,
      category: 'platform',
      action: 'tenant.gdpr_export',
      entityType: 'tenant',
      entityId: tenantId,
      clientIp: getClientIp(req),
    });
    res.json({ tenantId, exportedAt: new Date().toISOString(), ...payload });
  } catch (err) {
    next(err);
  }
});

router.post('/tenants/:id/switch', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const tenantId = String(req.params.id);
    if (!/^[0-9a-f-]{36}$/i.test(tenantId)) throw new AppError(400, 'Invalid tenant id');
    await recordAuditEvent({
      tenantId: req.user!.tenant_id,
      actorUserId: req.user!.id,
      category: 'platform',
      action: 'tenant.switch',
      entityType: 'tenant',
      entityId: tenantId,
      clientIp: getClientIp(req),
      metadata: { from: req.user!.tenant_id, to: tenantId },
    });
    res.json({ tenantId, header: 'X-Act-As-Tenant' });
  } catch (err) {
    next(err);
  }
});

router.put('/providers', validateBody(providerSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    await client.query(
      `INSERT INTO tenant_provider_settings (tenant_id, kind, config, updated_at)
       VALUES (current_tenant_id(), $1, $2::jsonb, now())
       ON CONFLICT (tenant_id, kind)
       DO UPDATE SET config = EXCLUDED.config, updated_at = now()`,
      [req.body.kind, JSON.stringify(req.body.config)],
    );
    res.json({ kind: req.body.kind, stored: true });
  } catch (err) {
    next(err);
  }
});

router.get('/providers/:kind', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const result = await client.query(
      'SELECT kind, config, updated_at FROM tenant_provider_settings WHERE kind = $1',
      [req.params.kind],
    );
    const row = result.rows[0];
    if (!row) {
      res.json({ kind: req.params.kind, config: null });
      return;
    }
    const config = { ...(row.config as Record<string, unknown>) };
    for (const secretKey of ['clientSecret', 'client_secret', 'password', 'apiKey', 'api_key']) {
      if (secretKey in config) config[secretKey] = '********';
    }
    res.json({ kind: row.kind, config, updatedAt: row.updated_at });
  } catch (err) {
    next(err);
  }
});

export default router;
