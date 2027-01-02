/* SPDX-License-Identifier: AGPL-3.0-only */
import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { db } from '../../data/db';
import { authenticate, requireRole, setTenantRLS, releaseTenantClient } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { AppError } from '../../middleware/errorHandler';
import {
  encryptSecret,
  loadLdapConfig,
  parseLdapUrl,
  publicLdapConfig,
  searchLdapUsers,
  testLdapConnection,
  type LdapConfig,
} from '../../auth/ldap';
import { upsertLdapUser } from '../../auth/ldap-provision';
import { loadTenantProvider } from '../../tenancy/providers';

const router = Router();
const admin = [authenticate, requireRole('admin'), setTenantRLS, releaseTenantClient] as const;

const ldapSettingsSchema = z.object({
  enabled: z.boolean(),
  url: z.string().max(500),
  startTls: z.boolean().optional(),
  bindDn: z.string().max(500).optional(),
  bindPassword: z.string().max(500).optional(),
  baseDn: z.string().max(500),
  userFilter: z.string().max(500).optional(),
  emailAttribute: z.string().max(80).optional(),
  firstNameAttribute: z.string().max(80).optional(),
  lastNameAttribute: z.string().max(80).optional(),
  displayNameAttribute: z.string().max(80).optional(),
  autoProvision: z.boolean().optional(),
  defaultRole: z.string().max(80).optional(),
  tlsRejectUnauthorized: z.boolean().optional(),
  mfaRequired: z.boolean().optional(),
});

async function storedLdap(tenantId: string): Promise<Record<string, unknown> | null> {
  return loadTenantProvider(tenantId, 'ldap');
}

router.get('/', ...admin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const stored = await storedLdap(req.user!.tenant_id);
    const mfa = await db.getOne<{ value: string }>(
      `SELECT value FROM tenant_settings WHERE tenant_id = $1 AND key = 'mfa_required'`,
      [req.user!.tenant_id],
    );
    res.json({
      ldap: publicLdapConfig(stored),
      mfa_required: mfa?.value === 'true',
    });
  } catch (err) {
    next(err);
  }
});

router.put('/', ...admin, validateBody(ldapSettingsSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const body = req.body as z.infer<typeof ldapSettingsSchema>;
    if (body.enabled) parseLdapUrl(body.url);
    const previous = await storedLdap(req.user!.tenant_id);
    let bindPasswordEnc = previous?.bindPasswordEnc ?? null;
    if (typeof body.bindPassword === 'string' && body.bindPassword.length > 0 && body.bindPassword !== '********') {
      bindPasswordEnc = await encryptSecret(body.bindPassword);
    }
    const defaultRole = body.defaultRole || 'user';
    const role = await db.getOne<{ id: string }>(
      'SELECT id FROM roles WHERE tenant_id = $1 AND name = $2',
      [req.user!.tenant_id, defaultRole],
    );
    if (!role) throw new AppError(400, 'Unknown default role');
    const config = {
      enabled: body.enabled,
      url: body.url,
      startTls: Boolean(body.startTls),
      bindDn: body.bindDn || '',
      bindPasswordEnc,
      baseDn: body.baseDn,
      userFilter: body.userFilter || '(|(mail={{email}})(userPrincipalName={{email}})(sAMAccountName={{username}}))',
      emailAttribute: body.emailAttribute || 'mail',
      firstNameAttribute: body.firstNameAttribute || 'givenName',
      lastNameAttribute: body.lastNameAttribute || 'sn',
      displayNameAttribute: body.displayNameAttribute || 'displayName',
      autoProvision: body.autoProvision !== false,
      defaultRole,
      tlsRejectUnauthorized: body.tlsRejectUnauthorized !== false,
    };
    await db.query(
      `INSERT INTO tenant_provider_settings (tenant_id, kind, config, updated_at)
       VALUES ($1, 'ldap', $2::jsonb, now())
       ON CONFLICT (tenant_id, kind)
       DO UPDATE SET config = EXCLUDED.config, updated_at = now()`,
      [req.user!.tenant_id, JSON.stringify(config)],
    );
    if (typeof body.mfaRequired === 'boolean') {
      await db.query(
        `INSERT INTO tenant_settings (tenant_id, key, value)
         VALUES ($1, 'mfa_required', $2)
         ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value`,
        [req.user!.tenant_id, body.mfaRequired ? 'true' : 'false'],
      );
    }
    const mfa = await db.getOne<{ value: string }>(
      `SELECT value FROM tenant_settings WHERE tenant_id = $1 AND key = 'mfa_required'`,
      [req.user!.tenant_id],
    );
    res.json({ ldap: publicLdapConfig(config as unknown as Record<string, unknown>), mfa_required: mfa?.value === 'true' });
  } catch (err) {
    next(err instanceof Error && !(err instanceof AppError) ? new AppError(400, err.message) : err);
  }
});

async function runtimeConfig(tenantId: string, overlay?: Partial<LdapConfig> & { bindPassword?: string }): Promise<LdapConfig> {
  const stored = await loadLdapConfig(tenantId);
  const view = publicLdapConfig(await storedLdap(tenantId));
  const bindPassword = overlay?.bindPassword && overlay.bindPassword !== '********'
    ? overlay.bindPassword
    : stored?.bindPassword || '';
  const cfg: LdapConfig = {
    enabled: true,
    url: overlay?.url || stored?.url || view.url,
    startTls: overlay?.startTls ?? stored?.startTls ?? view.startTls,
    bindDn: overlay?.bindDn ?? stored?.bindDn ?? view.bindDn,
    bindPassword,
    baseDn: overlay?.baseDn || stored?.baseDn || view.baseDn,
    userFilter: overlay?.userFilter || stored?.userFilter || view.userFilter,
    emailAttribute: overlay?.emailAttribute || stored?.emailAttribute || view.emailAttribute,
    firstNameAttribute: overlay?.firstNameAttribute || stored?.firstNameAttribute || view.firstNameAttribute,
    lastNameAttribute: overlay?.lastNameAttribute || stored?.lastNameAttribute || view.lastNameAttribute,
    displayNameAttribute: overlay?.displayNameAttribute || stored?.displayNameAttribute || view.displayNameAttribute,
    autoProvision: overlay?.autoProvision ?? stored?.autoProvision ?? view.autoProvision,
    defaultRole: overlay?.defaultRole || stored?.defaultRole || view.defaultRole,
    tlsRejectUnauthorized: overlay?.tlsRejectUnauthorized ?? stored?.tlsRejectUnauthorized ?? view.tlsRejectUnauthorized,
  };
  if (!cfg.url || !cfg.baseDn) throw new AppError(400, 'LDAP URL and base DN are required');
  parseLdapUrl(cfg.url);
  return cfg;
}

router.post('/test', ...admin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const cfg = await runtimeConfig(req.user!.tenant_id, req.body ?? {});
    const result = await testLdapConnection(cfg);
    res.json(result);
  } catch (err) {
    next(err instanceof Error && !(err instanceof AppError) ? new AppError(400, err.message) : err);
  }
});

router.post('/sync', ...admin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const cfg = await runtimeConfig(req.user!.tenant_id);
    const directoryUsers = await searchLdapUsers(cfg);
    let upserted = 0;
    for (const directoryUser of directoryUsers) {
      const row = await upsertLdapUser(req.user!.tenant_id, directoryUser, { ...cfg, autoProvision: true });
      if (row) upserted += 1;
    }
    res.json({ found: directoryUsers.length, upserted });
  } catch (err) {
    next(err instanceof Error && !(err instanceof AppError) ? new AppError(400, err.message) : err);
  }
});

export default router;
