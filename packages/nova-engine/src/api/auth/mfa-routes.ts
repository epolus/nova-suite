/* SPDX-License-Identifier: AGPL-3.0-only */
import { Router, Request, Response, NextFunction } from 'express';
import bcrypt from 'bcrypt';
import { z } from 'zod';
import { db } from '../../data/db';
import { authenticate, setTenantRLS, releaseTenantClient } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { AppError } from '../../middleware/errorHandler';
import { recordAuditEvent } from '../../audit/events';
import { getClientIp } from '../../middleware/client-ip';
import {
  beginMfaEnrollment,
  confirmMfaEnrollment,
  disableMfa,
  loadMfaState,
  mfaAttemptsExceeded,
  restoreMfaChallenge,
  takeMfaChallenge,
  tenantMfaRequired,
  verifyMfaCode,
} from '../../auth/mfa';
import { issueLoginSession } from '../../auth/complete-login';

const router = Router();
const requireAuth = [authenticate, setTenantRLS, releaseTenantClient] as const;

const tokenCodeSchema = z.object({
  mfa_token: z.string().min(16).max(128),
  code: z.string().min(6).max(32),
});

const tokenSchema = z.object({
  mfa_token: z.string().min(16).max(128),
});

const codeSchema = z.object({
  code: z.string().min(6).max(32),
});

const disableSchema = z.object({
  password: z.string().min(1).max(200).optional(),
  code: z.string().min(6).max(32),
});

async function loadChallengeUser(userId: string, tenantId: string) {
  return db.withTenantContext(tenantId, userId, 'user', () => db.getOne<{
    id: string;
    tenant_id: string;
    email: string;
    display_name: string;
    time_format: string;
    date_format: string;
    is_active: boolean;
  }>(
    `SELECT id, tenant_id, email, display_name, time_format, date_format, is_active
     FROM users WHERE id = $1`,
    [userId],
  ));
}

router.post('/verify', validateBody(tokenCodeSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { mfa_token: token, code } = req.body as { mfa_token: string; code: string };
    const challenge = await takeMfaChallenge(token);
    if (!challenge || challenge.setup) {
      throw new AppError(401, 'MFA challenge expired. Sign in again.');
    }
    const user = await loadChallengeUser(challenge.userId, challenge.tenantId);
    if (!user?.is_active) throw new AppError(401, 'MFA challenge expired. Sign in again.');

    const ok = await db.withTenantContext(user.tenant_id, user.id, 'user', () => verifyMfaCode(user.id, code));
    if (!ok) {
      const nextChallenge = { ...challenge, attempts: challenge.attempts + 1 };
      if (!mfaAttemptsExceeded(nextChallenge)) await restoreMfaChallenge(token, nextChallenge);
      void db.withTenantContext(user.tenant_id, user.id, 'user', () => recordAuditEvent({
        tenantId: user.tenant_id,
        actorUserId: user.id,
        category: 'auth',
        action: 'auth.mfa.failed',
        level: 'warning',
        clientIp: getClientIp(req),
      }));
      throw new AppError(400, 'Invalid authentication code');
    }

    await issueLoginSession(req, res, user, challenge.authMethod);
  } catch (err) {
    next(err);
  }
});

router.post('/setup-login', validateBody(tokenSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { mfa_token: token } = req.body as { mfa_token: string };
    const challenge = await takeMfaChallenge(token);
    if (!challenge?.setup) throw new AppError(401, 'MFA challenge expired. Sign in again.');
    const user = await loadChallengeUser(challenge.userId, challenge.tenantId);
    if (!user?.is_active) throw new AppError(401, 'MFA challenge expired. Sign in again.');
    const enrollment = await db.withTenantContext(user.tenant_id, user.id, 'user', () => beginMfaEnrollment(user.id, user.email));
    await restoreMfaChallenge(token, challenge);
    res.json(enrollment);
  } catch (err) {
    next(err);
  }
});

router.post('/confirm-login', validateBody(tokenCodeSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { mfa_token: token, code } = req.body as { mfa_token: string; code: string };
    const challenge = await takeMfaChallenge(token);
    if (!challenge?.setup) throw new AppError(401, 'MFA challenge expired. Sign in again.');
    const user = await loadChallengeUser(challenge.userId, challenge.tenantId);
    if (!user?.is_active) throw new AppError(401, 'MFA challenge expired. Sign in again.');
    const recoveryCodes = await db.withTenantContext(user.tenant_id, user.id, 'user', () => confirmMfaEnrollment(user.id, code));
    if (!recoveryCodes) {
      const nextChallenge = { ...challenge, attempts: challenge.attempts + 1 };
      if (!mfaAttemptsExceeded(nextChallenge)) await restoreMfaChallenge(token, nextChallenge);
      throw new AppError(400, 'Invalid authentication code');
    }
    const payloadUser = await loadChallengeUser(user.id, user.tenant_id);
    await issueLoginSession(req, res, payloadUser!, challenge.authMethod, { recovery_codes: recoveryCodes });
  } catch (err) {
    next(err);
  }
});

router.get('/', ...requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const state = await loadMfaState(req.user!.id);
    const required = await tenantMfaRequired(req.user!.tenant_id);
    res.json({
      enabled: state.enabled,
      required,
      recovery_codes_remaining: state.recoveryHashes.length,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/setup', ...requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const enrollment = await beginMfaEnrollment(req.user!.id, req.user!.email);
    res.json(enrollment);
  } catch (err) {
    next(err);
  }
});

router.post('/enable', ...requireAuth, validateBody(codeSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const recoveryCodes = await confirmMfaEnrollment(req.user!.id, req.body.code);
    if (!recoveryCodes) throw new AppError(400, 'Invalid authentication code');
    void recordAuditEvent({
      tenantId: req.user!.tenant_id,
      actorUserId: req.user!.id,
      category: 'auth',
      action: 'auth.mfa.enabled',
      clientIp: getClientIp(req),
    });
    res.json({ enabled: true, recovery_codes: recoveryCodes });
  } catch (err) {
    next(err);
  }
});

router.post('/disable', ...requireAuth, validateBody(disableSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const required = await tenantMfaRequired(req.user!.tenant_id);
    if (required) throw new AppError(403, 'This tenant requires multi-factor authentication');
    const row = await db.getOne<{ password_hash: string; source: string }>(
      'SELECT password_hash, source FROM users WHERE id = $1',
      [req.user!.id],
    );
    const codeOk = await verifyMfaCode(req.user!.id, req.body.code);
    if (!codeOk) throw new AppError(400, 'Invalid authentication code');
    if (row?.source !== 'ldap' && row?.source !== 'sso') {
      if (!req.body.password || !(await bcrypt.compare(req.body.password, row?.password_hash || ''))) {
        throw new AppError(400, 'Invalid password');
      }
    }
    await disableMfa(req.user!.id);
    void recordAuditEvent({
      tenantId: req.user!.tenant_id,
      actorUserId: req.user!.id,
      category: 'auth',
      action: 'auth.mfa.disabled',
      clientIp: getClientIp(req),
    });
    res.json({ enabled: false });
  } catch (err) {
    next(err);
  }
});

export default router;
