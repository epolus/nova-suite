/* SPDX-License-Identifier: AGPL-3.0-only */
import bcrypt from 'bcrypt';
import { randomBytes } from 'node:crypto';
import { db } from '../data/db';
import { config } from '../config';
import { OneTimeStore } from './one-time-store';
import {
  generateRecoveryCodes,
  generateTotpSecret,
  otpauthUrl,
  verifyTotp,
} from './totp';
import type { AuthMethod } from './session';

export type MfaChallenge = {
  userId: string;
  tenantId: string;
  authMethod: AuthMethod;
  setup: boolean;
  attempts: number;
};

export type MfaUserState = {
  enabled: boolean;
  secret: string | null;
  pendingSecret: string | null;
  recoveryHashes: string[];
};

const MFA_TTL_MS = 5 * 60 * 1000;
const MAX_MFA_ATTEMPTS = 5;
export const mfaChallenges = new OneTimeStore<MfaChallenge>('mfa-challenge', MFA_TTL_MS);

function requireMasterKey(): string {
  if (!config.credentials.masterKey || config.credentials.masterKey.length < 16) {
    throw new Error('CREDENTIALS_MASTER_KEY is not set or is too short (min 16 characters)');
  }
  return config.credentials.masterKey;
}

async function decryptOptional(enc: Buffer | string | null): Promise<string | null> {
  if (!enc) return null;
  const row = await db.getOne<{ secret: string }>(
    'SELECT pgp_sym_decrypt($1::bytea, $2::text)::text AS secret',
    [enc, requireMasterKey()],
  );
  return row?.secret ?? null;
}

export async function loadMfaState(userId: string): Promise<MfaUserState> {
  const row = await db.getOne<{
    mfa_enabled: boolean;
    mfa_secret_enc: Buffer | null;
    mfa_pending_secret_enc: Buffer | null;
    mfa_recovery_hashes: string[] | null;
  }>(
    `SELECT mfa_enabled, mfa_secret_enc, mfa_pending_secret_enc, mfa_recovery_hashes
     FROM users WHERE id = $1`,
    [userId],
  );
  return {
    enabled: Boolean(row?.mfa_enabled),
    secret: await decryptOptional(row?.mfa_secret_enc ?? null),
    pendingSecret: await decryptOptional(row?.mfa_pending_secret_enc ?? null),
    recoveryHashes: row?.mfa_recovery_hashes ?? [],
  };
}

export async function tenantMfaRequired(tenantId: string): Promise<boolean> {
  const row = await db.getOne<{ value: string }>(
    `SELECT value FROM tenant_settings WHERE tenant_id = $1 AND key = 'mfa_required'`,
    [tenantId],
  );
  return row?.value === 'true';
}

export async function issueMfaChallenge(challenge: Omit<MfaChallenge, 'attempts'>): Promise<string> {
  const token = randomBytes(24).toString('hex');
  await mfaChallenges.put(token, { ...challenge, attempts: 0 });
  return token;
}

export async function takeMfaChallenge(token: string): Promise<MfaChallenge | null> {
  if (!/^[0-9a-f]{48}$/i.test(token)) return null;
  return mfaChallenges.take(token);
}

export async function restoreMfaChallenge(token: string, challenge: MfaChallenge): Promise<void> {
  await mfaChallenges.put(token, challenge);
}

export function mfaAttemptsExceeded(challenge: MfaChallenge): boolean {
  return challenge.attempts >= MAX_MFA_ATTEMPTS;
}

export async function beginMfaEnrollment(userId: string, email: string): Promise<{ secret: string; otpauthUrl: string }> {
  const secret = generateTotpSecret();
  await db.query(
    `UPDATE users
     SET mfa_pending_secret_enc = pgp_sym_encrypt($2::text, $3::text)
     WHERE id = $1`,
    [userId, secret, requireMasterKey()],
  );
  return { secret, otpauthUrl: otpauthUrl({ secret, email }) };
}

export async function confirmMfaEnrollment(userId: string, code: string): Promise<string[] | null> {
  const state = await loadMfaState(userId);
  if (!state.pendingSecret || !verifyTotp(state.pendingSecret, code)) return null;
  const recoveryCodes = generateRecoveryCodes();
  const hashes = await Promise.all(recoveryCodes.map((item) => bcrypt.hash(item, config.auth.bcryptRounds)));
  await db.query(
    `UPDATE users
     SET mfa_enabled = true,
         mfa_secret_enc = mfa_pending_secret_enc,
         mfa_pending_secret_enc = NULL,
         mfa_recovery_hashes = $2,
         mfa_enrolled_at = now()
     WHERE id = $1`,
    [userId, hashes],
  );
  return recoveryCodes;
}

export async function disableMfa(userId: string): Promise<void> {
  await db.query(
    `UPDATE users
     SET mfa_enabled = false,
         mfa_secret_enc = NULL,
         mfa_pending_secret_enc = NULL,
         mfa_recovery_hashes = '{}',
         mfa_enrolled_at = NULL
     WHERE id = $1`,
    [userId],
  );
}

export async function verifyMfaCode(userId: string, code: string): Promise<boolean> {
  const state = await loadMfaState(userId);
  if (!state.enabled || !state.secret) return false;
  if (verifyTotp(state.secret, code)) return true;
  const recovery = String(code || '').trim().toLowerCase();
  if (!recovery) return false;
  for (let i = 0; i < state.recoveryHashes.length; i += 1) {
    const hash = state.recoveryHashes[i]!;
    if (await bcrypt.compare(recovery, hash)) {
      const remaining = state.recoveryHashes.filter((_, idx) => idx !== i);
      await db.query('UPDATE users SET mfa_recovery_hashes = $2 WHERE id = $1', [userId, remaining]);
      return true;
    }
  }
  return false;
}
