/* SPDX-License-Identifier: AGPL-3.0-only */
// ─── Nova Suite – Auth Routes ───
// POST /api/auth/login
// POST /api/auth/register   (admin only)
// GET  /api/auth/me

import { Router, Request, Response, NextFunction } from 'express';
import bcrypt from 'bcrypt';
import { config } from '../../config';
import { db } from '../../data/db';
import { loginSchema, registerSchema } from '../../domain/schemas';
import { validateBody } from '../../middleware/validate';
import { authenticate, authenticateOptional, requireRole, setTenantRLS, releaseTenantClient, getRequestClient, AuthUser } from '../../middleware/auth';
import { lookupActiveUsers, parseUserLookupQuery } from '../../domain/user-lookup';
import { verifyAccessToken } from '../../auth/jwt';
import {
  clearSessionCookie, isSessionId, readCredential, revokeSession,
} from '../../auth/session';
import { AppError } from '../../middleware/errorHandler';
import { recordAuditEvent } from '../../audit/events';
import { getClientIp } from '../../middleware/client-ip';
import { resolveLoginTenant } from '../../tenancy/resolve';
import { authenticateLdap, loadLdapConfig } from '../../auth/ldap';
import { upsertLdapUser } from '../../auth/ldap-provision';
import { finishFirstFactor, recordFailedLogin } from '../../auth/complete-login';

const router = Router();

/** Consecutive bad passwords before the account is temporarily locked. */
const MAX_FAILED_LOGINS = 5;
const LOCKOUT_MINUTES = 15;
/** Precomputed cost-12 bcrypt hash for constant-time comparison when user does not exist / is inactive / locked. */
const DUMMY_BCRYPT_HASH = '$2b$12$C6UzMDM.H6dfI/f/IKcEeO7uX0z5hQ9kY1x8Z3wV2tN4mP6rS0a1W';

// ─── POST /api/auth/login ───
router.post(
  '/login',
  validateBody(loginSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { email, password } = req.body;
      const loginTenant = await resolveLoginTenant(req);
      if (loginTenant.status !== 'active') {
        throw new AppError(403, 'This tenant is not available for sign-in');
      }

      const ldap = await loadLdapConfig(loginTenant.id).catch(() => null);
      if (!config.auth.localLoginEnabled && !ldap) {
        throw new AppError(403, 'Local login is disabled. Please sign in with SSO.');
      }

      // Pre-auth: SECURITY DEFINER lookup (FORCE RLS would hide all rows otherwise)
      let user = await db.getOne<{
        id: string;
        tenant_id: string;
        email: string;
        password_hash: string;
        display_name: string;
        time_format: '12h' | '24h';
        date_format: 'DD.MM.YYYY' | 'MM/DD/YYYY' | 'YYYY-MM-DD';
        is_active: boolean;
        locked_out: boolean;
      }>(
        'SELECT id, tenant_id, email, password_hash, display_name, time_format, date_format, is_active, locked_out FROM lookup_user_for_login($1, $2)',
        [email, loginTenant.id],
      );

      if (user && (!user.is_active || user.locked_out)) {
        await bcrypt.compare(password, DUMMY_BCRYPT_HASH);
        void db.withTenantContext(user.tenant_id, user.id, 'user', () => recordAuditEvent({
          tenantId: user!.tenant_id,
          actorUserId: user!.id,
          category: 'auth',
          action: 'auth.login.failed',
          level: 'warning',
          clientIp: getClientIp(req),
          metadata: { email, reason: !user!.is_active ? 'inactive_or_unknown' : 'locked_out' },
        }));
        throw new AppError(401, 'Invalid email or password');
      }

      const source = user
        ? await db.withTenantContext(user.tenant_id, user.id, 'user', () => db.getOne<{ source: string }>(
          'SELECT source FROM users WHERE id = $1',
          [user!.id],
        ))
        : null;
      const ldapOnly = source?.source === 'ldap';
      let method: 'password' | 'ldap' = 'password';
      let authenticated = false;

      if (user && config.auth.localLoginEnabled && !ldapOnly) {
        authenticated = await bcrypt.compare(password, user.password_hash);
      } else {
        await bcrypt.compare(password, DUMMY_BCRYPT_HASH);
      }

      if (!authenticated && ldap) {
        try {
          const directoryUser = await authenticateLdap(ldap, email, password);
          if (directoryUser) {
            const provisioned = await upsertLdapUser(loginTenant.id, directoryUser, ldap);
            if (provisioned?.is_active) {
              user = {
                id: provisioned.id,
                tenant_id: provisioned.tenant_id,
                email: provisioned.email,
                password_hash: user?.password_hash ?? '',
                display_name: provisioned.display_name,
                time_format: (provisioned.time_format === '12h' ? '12h' : '24h'),
                date_format: (['DD.MM.YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD'].includes(provisioned.date_format)
                  ? provisioned.date_format
                  : 'YYYY-MM-DD') as 'DD.MM.YYYY' | 'MM/DD/YYYY' | 'YYYY-MM-DD',
                is_active: true,
                locked_out: false,
              };
              authenticated = true;
              method = 'ldap';
            }
          }
        } catch {
          authenticated = false;
        }
      }

      if (!user || !authenticated) {
        if (!user) await bcrypt.compare(password, DUMMY_BCRYPT_HASH);
        await recordFailedLogin(user, email, req, MAX_FAILED_LOGINS, LOCKOUT_MINUTES);
        throw new AppError(401, 'Invalid email or password');
      }

      if (method === 'password') {
        const upgradedHash = bcrypt.getRounds(user.password_hash) < config.auth.bcryptRounds
          ? await bcrypt.hash(password, config.auth.bcryptRounds)
          : null;
        if (upgradedHash) {
          await db.withTenantContext(user.tenant_id, user.id, 'user', () => db.query(
            'UPDATE users SET password_hash = $2 WHERE id = $1',
            [user!.id, upgradedHash],
          ));
        }
      }

      await finishFirstFactor(req, res, user, method);
    } catch (err) {
      next(err);
    }
  },
);

const requireAuth = [authenticate, setTenantRLS, releaseTenantClient] as const;

async function endPresentedSession(
  req: Request,
  tenantId: string,
  userId: string,
  sessionId: string,
  source: 'bearer' | 'cookie',
): Promise<void> {
  const revoked = await db.withTenantContext(tenantId, userId, 'user', (client) => revokeSession(client, sessionId));
  if (!revoked) return;
  void db.withTenantContext(tenantId, userId, 'user', () => recordAuditEvent({
    tenantId,
    actorUserId: userId,
    category: 'auth',
    action: 'auth.logout',
    clientIp: getClientIp(req),
    metadata: { source },
  }));
}

// ─── POST /api/auth/logout ───
// Always clears the cookie. Revokes the session when the Bearer token still verifies,
// or when the cookie carries a session id we can find.
router.post('/logout', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const credential = readCredential(req);
    if (credential?.source === 'bearer') {
      let user: AuthUser | null = null;
      try {
        user = verifyAccessToken(credential.token);
      } catch {
        user = null;
      }
      if (user?.sid) {
        await endPresentedSession(req, user.tenant_id, user.id, user.sid, 'bearer');
      }
    } else if (credential?.source === 'cookie' && isSessionId(credential.sessionId)) {
      const session = await db.lookupSessionUser(credential.sessionId);
      if (session) {
        await endPresentedSession(req, session.tenant_id, session.id, credential.sessionId, 'cookie');
      }
    }
    clearSessionCookie(req, res);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

// ─── POST /api/auth/register (admin only) ───
router.post(
  '/register',
  ...requireAuth,
  requireRole('admin'),
  validateBody(registerSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const {
        email, password, first_name, last_name, display_name,
        title: jobTitle, phone, mobile, location, timezone, time_format, date_format, employee_type,
        company, preferred_language, start_date, last_working_date,
        user_id, manager_id, department_id, cost_center_id, role_ids,
      } = req.body;
      const tenantId = req.user!.tenant_id;

      // Check for duplicate
      const existing = await db.getOne('SELECT id FROM users WHERE tenant_id = $1 AND email = $2', [
        tenantId,
        email,
      ]);
      if (existing) {
        throw new AppError(409, 'A user with this email already exists');
      }

      const passwordHash = await bcrypt.hash(password, config.auth.bcryptRounds);

      const newUser = await db.getOne<{ id: string }>(
        `INSERT INTO users (
          tenant_id, user_id, email, password_hash,
          first_name, last_name, display_name, title,
          phone, mobile, location, timezone, time_format, date_format,
          employee_type, company, preferred_language,
          start_date, last_working_date,
          manager_id, department_id, cost_center_id, source
        ) VALUES (
          $1, $2, $3, $4,
          $5, $6, $7, $8,
          $9, $10, $11, $12, $13, $14,
          $15, $16, $17,
          $18, $19,
          $20, $21, $22, 'manual'
        ) RETURNING id`,
        [
          tenantId, user_id || null, email, passwordHash,
          first_name || null, last_name || null, display_name, jobTitle || null,
          phone || null, mobile || null, location || 'Zurich', timezone || 'UTC', time_format || '24h', date_format || 'YYYY-MM-DD',
          employee_type || 'employee', company || null, preferred_language || 'en',
          start_date || null, last_working_date || null,
          manager_id || null, department_id || null, cost_center_id || null,
        ],
      );

      // Assign roles
      if (role_ids && role_ids.length > 0) {
        for (const roleId of role_ids) {
          await db.query(
            `INSERT INTO user_roles (tenant_id, user_id, role_id, granted_by)
             VALUES ($1, $2, $3, $4)`,
            [tenantId, newUser!.id, roleId, req.user!.id],
          );
        }
      }

      // Fetch assigned role names
      const roleRows = await db.getMany<{ name: string }>(
        `SELECT r.name FROM user_roles ur
         JOIN roles r ON r.id = ur.role_id
         WHERE ur.user_id = $1`,
        [newUser!.id],
      );

      res.status(201).json({
        id: newUser!.id,
        email,
        display_name,
        user_id: user_id || null,
        roles: roleRows.map((r) => r.name),
      });
    } catch (err) {
      next(err);
    }
  },
);

// ─── GET /api/auth/me ───
// Soft auth: anonymous visitors get 200 { user: null } so the SPA bootstrap
// probe does not show up as a failed network request in DevTools.
router.get(
  '/me',
  authenticateOptional,
  setTenantRLS,
  releaseTenantClient,
  (req: Request, res: Response) => {
    res.json({ user: req.user ?? null });
  },
);

// ─── PATCH /api/auth/me/time-format ───
router.patch('/me/time-format', ...requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const value = req.body?.time_format;
    if (value !== '12h' && value !== '24h') {
      throw new AppError(400, 'time_format must be either "12h" or "24h"');
    }

    await db.query(
      'UPDATE users SET time_format = $1 WHERE id = $2 AND tenant_id = $3',
      [value, req.user!.id, req.user!.tenant_id],
    );

    req.user = { ...req.user!, time_format: value };
    res.json({ user: req.user });
  } catch (err) {
    next(err);
  }
});

// ─── PATCH /api/auth/me/date-format ───
router.patch('/me/date-format', ...requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const value = req.body?.date_format;
    if (!['DD.MM.YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD'].includes(value)) {
      throw new AppError(400, 'date_format must be one of "DD.MM.YYYY", "MM/DD/YYYY", or "YYYY-MM-DD"');
    }

    await db.query(
      'UPDATE users SET date_format = $1 WHERE id = $2 AND tenant_id = $3',
      [value, req.user!.id, req.user!.tenant_id],
    );

    req.user = { ...req.user!, date_format: value };
    res.json({ user: req.user });
  } catch (err) {
    next(err);
  }
});

// ─── GET /api/auth/me/preferences/:scope ───
router.get('/me/preferences/:scope', ...requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const scope = String(req.params.scope || '').trim();
    if (!scope || scope.length > 120 || !/^[a-zA-Z0-9:_-]+$/.test(scope)) {
      throw new AppError(400, 'Invalid preference scope');
    }

    const row = await db.getOne<{ value: Record<string, unknown> }>(
      `SELECT value
       FROM user_preferences
       WHERE tenant_id = $1
         AND user_id = $2
         AND scope = $3`,
      [req.user!.tenant_id, req.user!.id, scope],
    );

    res.json({ preference: row?.value ?? null });
  } catch (err) {
    next(err);
  }
});

// ─── PUT /api/auth/me/preferences/:scope ───
router.put('/me/preferences/:scope', ...requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const scope = String(req.params.scope || '').trim();
    if (!scope || scope.length > 120 || !/^[a-zA-Z0-9:_-]+$/.test(scope)) {
      throw new AppError(400, 'Invalid preference scope');
    }
    const value = req.body?.value;
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new AppError(400, 'Preference value must be an object');
    }

    await db.query(
      `INSERT INTO user_preferences (tenant_id, user_id, scope, value)
       VALUES ($1, $2, $3, $4::jsonb)
       ON CONFLICT (tenant_id, user_id, scope)
       DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [req.user!.tenant_id, req.user!.id, scope, JSON.stringify(value)],
    );

    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

// ─── GET /api/auth/users (for user_ref dropdowns) ───
router.get(
  '/users',
  ...requireAuth,
  requireRole('admin', 'fulfiller', 'configuration_manager', 'user', 'on_call_admin', 'on_call'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const tenantId = req.user!.tenant_id;
      const client = getRequestClient(req);
      const result = await lookupActiveUsers(client, {
        tenantId,
        ...parseUserLookupQuery(req.query as Record<string, unknown>),
      });
      res.json({ users: result });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
