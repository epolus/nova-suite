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
import { authenticate, authenticateOptional, requireRole, setTenantRLS, releaseTenantClient, AuthUser } from '../../middleware/auth';
import { verifyAccessToken } from '../../auth/jwt';
import {
  clearSessionCookie, isSessionId, issueSession, newSessionId, readCredential, revokeSession, setSessionCookie,
} from '../../auth/session';
import { AppError } from '../../middleware/errorHandler';
import { recordAuditEvent } from '../../audit/events';
import { getClientIp } from '../../middleware/client-ip';
import { resolveLoginTenant } from '../../tenancy/resolve';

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
      if (!config.auth.localLoginEnabled) {
        throw new AppError(403, 'Local login is disabled. Please sign in with SSO.');
      }

      const { email, password } = req.body;
      const loginTenant = await resolveLoginTenant(req);
      if (loginTenant.status !== 'active') {
        throw new AppError(403, 'This tenant is not available for sign-in');
      }

      // Pre-auth: SECURITY DEFINER lookup (FORCE RLS would hide all rows otherwise)
      const user = await db.getOne<{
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

      if (!user || !user.is_active || user.locked_out) {
        // Equalize response timing to mitigate email/account-status enumeration
        await bcrypt.compare(password, DUMMY_BCRYPT_HASH);
        if (user?.tenant_id) {
          void db.withTenantContext(user.tenant_id, user.id, 'user', () => recordAuditEvent({
            tenantId: user.tenant_id,
            actorUserId: user.id,
            category: 'auth',
            action: 'auth.login.failed',
            level: 'warning',
            clientIp: getClientIp(req),
            metadata: { email, reason: !user.is_active ? 'inactive_or_unknown' : 'locked_out' },
          }));
        }
        throw new AppError(401, 'Invalid email or password');
      }

      const valid = await bcrypt.compare(password, user.password_hash);
      if (!valid) {
        const failure = await db.withTenantContext(user.tenant_id, user.id, 'user', () => db.getOne<{
          locked_out: boolean;
          failed_login_count: number;
        }>(
          `UPDATE users
           SET failed_login_count = failed_login_count + 1,
               last_failed_login_at = now(),
               locked_out = (failed_login_count + 1 >= $2),
               locked_at = CASE
                 WHEN failed_login_count + 1 >= $2 THEN now()
                 ELSE locked_at
               END,
               locked_until = CASE
                 WHEN failed_login_count + 1 >= $2 THEN now() + ($3 * interval '1 minute')
                 ELSE locked_until
               END,
               lock_reason = CASE
                 WHEN failed_login_count + 1 >= $2 THEN 'failed_logins'
                 ELSE lock_reason
               END
           WHERE id = $1
           RETURNING locked_out, failed_login_count`,
          [user.id, MAX_FAILED_LOGINS, LOCKOUT_MINUTES],
        ));
        void db.withTenantContext(user.tenant_id, user.id, 'user', () => recordAuditEvent({
          tenantId: user.tenant_id,
          actorUserId: user.id,
          category: 'auth',
          action: 'auth.login.failed',
          level: 'warning',
          clientIp: getClientIp(req),
          metadata: {
            email,
            reason: failure?.locked_out ? 'locked_out' : 'invalid_password',
            failed_login_count: failure?.failed_login_count ?? null,
          },
        }));
        throw new AppError(401, 'Invalid email or password');
      }

      const upgradedHash = bcrypt.getRounds(user.password_hash) < config.auth.bcryptRounds
        ? await bcrypt.hash(password, config.auth.bcryptRounds)
        : null;
      await db.withTenantContext(user.tenant_id, user.id, 'user', () => db.query(
        `UPDATE users
         SET last_login_at = now(),
             failed_login_count = 0,
             locked_out = false,
             locked_at = NULL,
             locked_until = NULL,
             lock_reason = NULL,
             password_hash = COALESCE($2, password_hash)
         WHERE id = $1`,
        [user.id, upgradedHash],
      ));

      const roles = (await db.resolveUserAccess(user.id, user.tenant_id))?.roles ?? [];

      const payload: AuthUser = {
        id: user.id,
        tenant_id: user.tenant_id,
        email: user.email,
        display_name: user.display_name,
        time_format: user.time_format || '24h',
        date_format: user.date_format || 'YYYY-MM-DD',
        roles: roles.length > 0 ? roles : ['user'],
      };

      // Cookie value is `sessionId` from newSessionId(), not the access token issueSession returns.
      const sessionId = newSessionId();
      const session = await issueSession(req, payload, 'password', sessionId);
      setSessionCookie(req, res, sessionId, session.expiresAt);

      // The browser app relies on the httpOnly cookie; the body token is for API clients (Bearer).
      res.json({
        token: session.token,
        expires_at: session.expiresAt.toISOString(),
        user: payload,
      });
      void db.withTenantContext(user.tenant_id, user.id, roles.join(',') || 'user', () => recordAuditEvent({
        tenantId: user.tenant_id,
        actorUserId: user.id,
        category: 'auth',
        action: 'auth.login.success',
        clientIp: getClientIp(req),
        metadata: { method: 'password' },
      }));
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
      const result = await db.getMany(
        `SELECT u.id, u.email, u.display_name, u.user_id, u.phone, u.mobile, u.vip,
                COALESCE(
                  array_agg(r.name ORDER BY r.name) FILTER (WHERE r.name IS NOT NULL),
                  ARRAY[]::text[]
                ) AS roles
         FROM users u
         LEFT JOIN user_roles ur ON ur.user_id = u.id
         LEFT JOIN roles r ON r.id = ur.role_id
         WHERE u.tenant_id = $1 AND u.is_active = true
         GROUP BY u.id
         ORDER BY u.display_name`,
        [tenantId],
      );
      res.json({ users: result });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
