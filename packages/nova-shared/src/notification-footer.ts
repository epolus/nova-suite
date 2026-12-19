/* SPDX-License-Identifier: AGPL-3.0-only */

import {
  escapeHtml,
  renderNotificationTemplate,
  resolveTemplateForLocale,
  toPlainTextFromHtml,
} from './notification-locale';

export type EmailFooterMode = 'tenant_default' | 'none' | 'specific';

export type EmailFooterTemplate = {
  locale: string;
  body_text: string | null;
  body_html: string | null;
};

export type ResolvedEmailFooter = {
  text: string | null;
  html: string | null;
  locale: string;
};

export function isEmailFooterMode(value: unknown): value is EmailFooterMode {
  return value === 'tenant_default' || value === 'none' || value === 'specific';
}

export function resolveEmailFooterTemplate(
  templates: EmailFooterTemplate[],
  requestedLocale: string,
): { locale: string; template: EmailFooterTemplate } | null {
  if (templates.length === 0) return null;
  return resolveTemplateForLocale(templates, requestedLocale);
}

export function appendEmailFooter(input: {
  bodyText: string | null;
  bodyHtml: string | null;
  footer: ResolvedEmailFooter | null;
}): { bodyText: string | null; bodyHtml: string | null } {
  if (!input.footer) {
    return { bodyText: input.bodyText, bodyHtml: input.bodyHtml };
  }

  const footerText = (input.footer.text || (input.footer.html ? toPlainTextFromHtml(input.footer.html) : '')).trim();
  const bodyText = footerText
    ? `${(input.bodyText || '').trim()}\n\n${footerText}`.trim()
    : input.bodyText;

  if (!input.bodyHtml) {
    return { bodyText, bodyHtml: input.bodyHtml };
  }

  const footerHtml = (input.footer.html || (footerText ? `<p>${escapeHtml(footerText)}</p>` : '')).trim();
  const bodyHtml = footerHtml
    ? `${input.bodyHtml}\n${footerHtml}`
    : input.bodyHtml;

  return { bodyText, bodyHtml };
}

export function renderEmailFooter(
  templates: EmailFooterTemplate[],
  requestedLocale: string,
  vars: Record<string, string> = {},
): ResolvedEmailFooter | null {
  const resolved = resolveEmailFooterTemplate(templates, requestedLocale);
  if (!resolved) return null;
  const text = resolved.template.body_text
    ? renderNotificationTemplate(resolved.template.body_text, vars)
    : null;
  const html = resolved.template.body_html
    ? renderNotificationTemplate(resolved.template.body_html, vars, true)
    : null;
  if (!text && !html) return null;
  return { text, html, locale: resolved.locale };
}
