/* SPDX-License-Identifier: AGPL-3.0-only */
import type { Request, Response } from 'express';
import { db } from '../data/db';
import type { AuthUser } from './types';
import { issueSession, newSessionId, setSessionCookie, type AuthMethod } from './session';
import { recordAuditEvent } from '../audit/events';
import { getClientIp } from '../middleware/client-ip';
import { issueMfaChallenge, loadMfaState, tenantMfaRequired } from './mfa';

export type LoginUserRow = {
  id: string;
  tenant_id: string;
  email: string;
  display_name: string;
  time_format: '12h' | '24h' | string;
  date_format: 'DD.MM.YYYY' | 'MM/DD/YYYY' | 'YYYY-MM-DD' | string;
};

export async function buildAuthPayload(user: LoginUserRow): Promise<AuthUser> {
  const roles = (await db.resolveUserAccess(user.id, user.tenant_id))?.roles ?? [];
  return {
    id: user.id,
    tenant_id: user.tenant_id,
    email: user.email,
    display_name: user.display_name,
    time_format: user.time_format === '12h' ? '12h' : '24h',
    date_format: user.date_format === 'DD.MM.YYYY' || user.date_format === 'MM/DD/YYYY' || user.date_format === 'YYYY-MM-DD'
      ? user.date_format
      : 'YYYY-MM-DD',
    roles: roles.length > 0 ? roles : ['user'],
  };
}

export async function markLoginSuccess(user: LoginUserRow): Promise<void> {
  await db.withTenantContext(user.tenant_id, user.id, 'user', () => db.query(
    `UPDATE users
     SET last_login_at = now(),
         failed_login_count = 0,
         locked_out = false,
         locked_at = NULL,
         locked_until = NULL,
         lock_reason = NULL
     WHERE id = $1`,
    [user.id],
  ));
}

export async function issueLoginSession(
  req: Request,
  res: Response,
  user: LoginUserRow,
  method: AuthMethod,
  extra: Record<string, unknown> = {},
): Promise<AuthUser> {
  const payload = await buildAuthPayload(user);
  const sessionId = newSessionId();
  const session = await issueSession(req, payload, method, sessionId);
  setSessionCookie(req, res, sessionId, session.expiresAt);
  res.json({
    token: session.token,
    expires_at: session.expiresAt.toISOString(),
    user: payload,
    ...extra,
  });
  void db.withTenantContext(user.tenant_id, user.id, payload.roles.join(',') || 'user', () => recordAuditEvent({
    tenantId: user.tenant_id,
    actorUserId: user.id,
    category: 'auth',
    action: 'auth.login.success',
    clientIp: getClientIp(req),
    metadata: { method },
  }));
  return payload;
}

export async function finishFirstFactor(
  req: Request,
  res: Response,
  user: LoginUserRow,
  method: AuthMethod,
): Promise<void> {
  await markLoginSuccess(user);
  const decided = await db.withTenantContext(user.tenant_id, user.id, 'user', async () => {
    const state = await loadMfaState(user.id);
    const required = await tenantMfaRequired(user.tenant_id);
    return { enabled: state.enabled, required };
  });

  if (decided.enabled || decided.required) {
    const token = await issueMfaChallenge({
      userId: user.id,
      tenantId: user.tenant_id,
      authMethod: method,
      setup: !decided.enabled && decided.required,
    });
    res.json({
      mfa_required: decided.enabled,
      mfa_setup_required: !decided.enabled && decided.required,
      mfa_token: token,
    });
    return;
  }

  await issueLoginSession(req, res, user, method);
}

export async function recordFailedLogin(
  user: { id: string; tenant_id: string } | null,
  email: string,
  req: Request,
  maxFailed: number,
  lockoutMinutes: number,
): Promise<void> {
  if (!user) return;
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
    [user.id, maxFailed, lockoutMinutes],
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
}
