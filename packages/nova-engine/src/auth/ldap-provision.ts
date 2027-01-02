/* SPDX-License-Identifier: AGPL-3.0-only */
import bcrypt from 'bcrypt';
import { randomBytes } from 'node:crypto';
import { db } from '../data/db';
import { config } from '../config';
import type { LdapConfig, LdapDirectoryUser } from './ldap';

const SYSTEM_USER_ID = '00000000-0000-0000-0000-000000000000';

export async function upsertLdapUser(
  tenantId: string,
  directoryUser: LdapDirectoryUser,
  cfg: LdapConfig,
): Promise<{
  id: string;
  tenant_id: string;
  email: string;
  display_name: string;
  time_format: string;
  date_format: string;
  is_active: boolean;
  source: string;
} | null> {
  return db.withTenantContext(tenantId, SYSTEM_USER_ID, 'admin', async () => {
    const existing = await db.getOne<{
      id: string;
      tenant_id: string;
      email: string;
      display_name: string;
      time_format: string;
      date_format: string;
      is_active: boolean;
      source: string;
    }>(
      `SELECT id, tenant_id, email, display_name, time_format, date_format, is_active, source
       FROM users
       WHERE tenant_id = $1 AND (lower(email) = lower($2) OR ldap_dn = $3)
       ORDER BY created_at
       LIMIT 1`,
      [tenantId, directoryUser.email, directoryUser.dn],
    );

    if (existing) {
      await db.query(
        `UPDATE users
         SET ldap_dn = $2,
             first_name = COALESCE($3, first_name),
             last_name = COALESCE($4, last_name),
             display_name = COALESCE(NULLIF($5, ''), display_name),
             source = CASE WHEN source = 'manual' THEN source ELSE 'ldap' END,
             updated_at = now()
         WHERE id = $1`,
        [existing.id, directoryUser.dn, directoryUser.firstName, directoryUser.lastName, directoryUser.displayName],
      );
      return { ...existing, display_name: directoryUser.displayName || existing.display_name };
    }

    if (!cfg.autoProvision) return null;

    const passwordHash = await bcrypt.hash(randomBytes(32).toString('hex'), config.auth.bcryptRounds);
    const created = await db.getOne<{
      id: string;
      tenant_id: string;
      email: string;
      display_name: string;
      time_format: string;
      date_format: string;
      is_active: boolean;
      source: string;
    }>(
      `INSERT INTO users (
         tenant_id, email, password_hash, first_name, last_name, display_name,
         ldap_dn, source, is_active
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'ldap', true)
       RETURNING id, tenant_id, email, display_name, time_format, date_format, is_active, source`,
      [
        tenantId,
        directoryUser.email,
        passwordHash,
        directoryUser.firstName,
        directoryUser.lastName,
        directoryUser.displayName,
        directoryUser.dn,
      ],
    );
    if (!created) return null;

    const roleName = cfg.defaultRole || 'user';
    await db.query(
      `INSERT INTO user_roles (tenant_id, user_id, role_id)
       SELECT $1, $2, r.id FROM roles r
       WHERE r.tenant_id = $1 AND r.name = $3
       ON CONFLICT (tenant_id, user_id, role_id) DO NOTHING`,
      [tenantId, created.id, roleName],
    );
    return created;
  });
}
