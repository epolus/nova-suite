/* SPDX-License-Identifier: AGPL-3.0-only */
import type { PoolClient } from 'pg';
import {
  resolveRecipientLocale,
  renderSystemNotification,
  type SystemNotificationKey,
} from '@nova-suite/shared';

export async function loadTenantDefaultLocale(client: PoolClient): Promise<string> {
  const tenantLocaleRes = await client.query<{ value: string }>(
    `SELECT value
     FROM tenant_settings
     WHERE tenant_id = current_tenant_id()
       AND key = 'default_locale'
     LIMIT 1`,
  );
  return tenantLocaleRes.rows[0]?.value || 'en';
}

export async function loadUserLocales(
  client: PoolClient,
  userIds: string[],
): Promise<Map<string, string>> {
  const locales = new Map<string, string>();
  if (userIds.length === 0) return locales;
  const tenantDefaultLocale = await loadTenantDefaultLocale(client);
  const recipientRes = await client.query<{
    id: string;
    preferred_language: string | null;
    locale_preference: string | null;
  }>(
    `SELECT u.id, u.preferred_language, up.value->>'value' AS locale_preference
     FROM users u
     LEFT JOIN user_preferences up
       ON up.tenant_id = current_tenant_id()
      AND up.user_id = u.id
      AND up.scope = 'ui:locale'
     WHERE u.tenant_id = current_tenant_id()
       AND u.id = ANY($1::uuid[])`,
    [userIds],
  );
  for (const row of recipientRes.rows) {
    locales.set(row.id, resolveRecipientLocale(row, tenantDefaultLocale));
  }
  for (const userId of userIds) {
    if (!locales.has(userId)) locales.set(userId, resolveRecipientLocale({}, tenantDefaultLocale));
  }
  return locales;
}

export function renderLocalizedSystemNotice(
  key: SystemNotificationKey,
  locale: string,
  vars: Record<string, string> = {},
): string {
  return renderSystemNotification(key, locale, vars);
}
