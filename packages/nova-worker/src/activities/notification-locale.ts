/* SPDX-License-Identifier: AGPL-3.0-only */
import {
  resolveRecipientLocale,
  renderSystemNotification,
  renderSystemNotificationRef,
  type SystemNotificationKey,
  type SystemNotificationMessage,
} from '@nova-suite/shared';

type Queryable = {
  query: (
    text: string,
    params?: unknown[],
  ) => Promise<{ rows: Array<Record<string, unknown>> }>;
};

export async function loadTenantDefaultLocale(client: Queryable): Promise<string> {
  const tenantLocaleRes = await client.query(
    `SELECT value
     FROM tenant_settings
     WHERE tenant_id = current_tenant_id()
       AND key = 'default_locale'
     LIMIT 1`,
  );
  return String(tenantLocaleRes.rows[0]?.value || 'en');
}

export async function loadUserLocales(
  client: Queryable,
  userIds: string[],
): Promise<Map<string, string>> {
  const locales = new Map<string, string>();
  if (userIds.length === 0) return locales;
  const tenantDefaultLocale = await loadTenantDefaultLocale(client);
  const recipientRes = await client.query(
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
    locales.set(String(row.id), resolveRecipientLocale({
      preferred_language: row.preferred_language == null ? null : String(row.preferred_language),
      locale_preference: row.locale_preference == null ? null : String(row.locale_preference),
    }, tenantDefaultLocale));
  }
  for (const userId of userIds) {
    if (!locales.has(userId)) locales.set(userId, resolveRecipientLocale({}, tenantDefaultLocale));
  }
  return locales;
}

export async function loadUserLocale(client: Queryable, userId: string): Promise<string> {
  const locales = await loadUserLocales(client, [userId]);
  return locales.get(userId) || 'en';
}

export function renderLocalizedSystemNotice(
  key: SystemNotificationKey,
  locale: string,
  vars: Record<string, string> = {},
): string {
  return renderSystemNotification(key, locale, vars);
}

export function renderLocalizedMessage(
  message: SystemNotificationMessage,
  locale: string,
): string {
  return renderSystemNotificationRef(message, locale);
}
