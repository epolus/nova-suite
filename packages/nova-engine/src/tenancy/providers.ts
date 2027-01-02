/* SPDX-License-Identifier: AGPL-3.0-only */
import { db } from '../data/db';

const SYSTEM_USER_ID = '00000000-0000-0000-0000-000000000000';

export async function loadTenantProvider(
  tenantId: string,
  kind: 'oidc' | 'smtp' | 'ai' | 'ldap',
): Promise<Record<string, unknown> | null> {
  return db.withTenantContext(tenantId, SYSTEM_USER_ID, 'admin', async () => {
    const row = await db.getOne<{ config: Record<string, unknown> }>(
      'SELECT config FROM tenant_provider_settings WHERE tenant_id = $1 AND kind = $2',
      [tenantId, kind],
    );
    return row?.config ?? null;
  });
}
