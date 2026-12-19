/* SPDX-License-Identifier: AGPL-3.0-only */

export const NOTIFICATION_LOCALES = ['en', 'de', 'de-ch', 'fr', 'it'] as const;
export type NotificationLocale = (typeof NOTIFICATION_LOCALES)[number];

const SUPPORTED_LOCALES = new Set<string>(NOTIFICATION_LOCALES);

export type LocaleTemplate = {
  locale: string;
};

export function normalizeLocale(raw: string | null | undefined): string {
  const value = String(raw || '').trim().toLowerCase();
  if (!value) return '';
  if (SUPPORTED_LOCALES.has(value)) return value;
  const base = value.split('-')[0] || '';
  if (SUPPORTED_LOCALES.has(base)) return base;
  return '';
}

export function resolveRecipientLocale(
  recipient: { locale_preference?: string | null; preferred_language?: string | null },
  tenantDefaultLocale: string,
): string {
  return (
    normalizeLocale(recipient.locale_preference)
    || normalizeLocale(recipient.preferred_language)
    || normalizeLocale(tenantDefaultLocale)
    || 'en'
  );
}

export function resolveTemplateForLocale<T extends LocaleTemplate>(
  templates: T[],
  requestedLocale: string,
): { locale: string; template: T } {
  if (templates.length === 0) {
    throw new Error('at least one template is required');
  }

  const normalizedRequested = normalizeLocale(requestedLocale);
  const byLocale = new Map(templates.map((template) => [normalizeLocale(template.locale), template]));
  const exact = normalizedRequested ? byLocale.get(normalizedRequested) : undefined;
  if (exact) return { locale: normalizedRequested, template: exact };
  const base = normalizedRequested.split('-')[0] || '';
  if (base && byLocale.has(base)) {
    return { locale: base, template: byLocale.get(base)! };
  }
  const english = byLocale.get('en');
  if (english) return { locale: 'en', template: english };
  const first = templates[0]!;
  return { locale: normalizeLocale(first.locale) || 'en', template: first };
}

export function renderNotificationTemplate(
  template: string,
  vars: Record<string, string>,
  htmlEscape = false,
): string {
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (_match, key: string) => {
    const raw = vars[key] ?? '';
    return htmlEscape ? escapeHtml(raw) : raw;
  });
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function toPlainTextFromHtml(html: string): string {
  let plain = '';
  let index = 0;
  while (index < html.length) {
    if (html[index] === '<') {
      const close = html.indexOf('>', index + 1);
      if (close === -1) {
        plain += html.slice(index);
        break;
      }
      plain += ' ';
      index = close + 1;
      continue;
    }
    plain += html[index];
    index += 1;
  }
  return plain.replace(/\s+/g, ' ').trim();
}
