/* SPDX-License-Identifier: AGPL-3.0-only */
import { isEmailFooterMode, type EmailFooterMode } from '@nova-suite/shared';
import { AppError } from '../middleware/errorHandler';

export type NotificationFooterTemplateInput = {
  locale: string;
  body_text: string | null;
  body_html: string | null;
};

function blankToNull(raw: unknown): string | null {
  if (raw == null) return null;
  const value = String(raw).trim();
  return value || null;
}

export function normalizeFooterMode(raw: unknown): EmailFooterMode {
  if (raw === undefined || raw === null || raw === '') return 'tenant_default';
  if (!isEmailFooterMode(raw)) throw new AppError(400, 'email_footer_mode must be tenant_default, none, or specific');
  return raw;
}

export function normalizeFooterTemplates(raw: unknown): NotificationFooterTemplateInput[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new AppError(400, 'at least one footer locale is required');
  }
  const seen = new Set<string>();
  const templates: NotificationFooterTemplateInput[] = [];
  for (const entry of raw as Array<Record<string, unknown>>) {
    const locale = String(entry.locale || '').trim().toLowerCase();
    if (!locale) throw new AppError(400, 'footer locale is required');
    if (!/^[a-z]{2}(?:-[a-z]{2})?$/.test(locale)) {
      throw new AppError(400, `unsupported locale format "${locale}"`);
    }
    if (seen.has(locale)) throw new AppError(400, `duplicate locale "${locale}" in footer templates`);
    seen.add(locale);
    const bodyText = blankToNull(entry.body_text);
    const bodyHtml = blankToNull(entry.body_html);
    if (!bodyText && !bodyHtml) {
      throw new AppError(400, `body_text or body_html is required for footer locale "${locale}"`);
    }
    templates.push({ locale, body_text: bodyText, body_html: bodyHtml });
  }
  if (!templates.some((template) => template.locale === 'en')) {
    throw new AppError(400, 'an English footer template is required');
  }
  return templates;
}
