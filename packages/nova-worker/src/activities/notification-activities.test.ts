/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import {
  appendEmailFooter,
  normalizeLocale,
  renderEmailFooter,
  renderNotificationTemplate,
  resolveRecipientLocale,
  resolveTemplateForLocale,
  toPlainTextFromHtml,
} from '@nova-suite/shared';

describe('notification locale/template helpers', () => {
  it('normalizes locale with base fallback', () => {
    expect(normalizeLocale('DE-CH')).toBe('de-ch');
    expect(normalizeLocale('de-at')).toBe('de');
    expect(normalizeLocale('xx')).toBe('');
  });

  it('resolves recipient locale with fallback chain', () => {
    const preferred = resolveRecipientLocale(
      { locale_preference: 'fr', preferred_language: 'de' },
      'it',
    );
    expect(preferred).toBe('fr');

    const fromUserLanguage = resolveRecipientLocale(
      { locale_preference: null, preferred_language: 'de-ch' },
      'it',
    );
    expect(fromUserLanguage).toBe('de-ch');

    const fromTenant = resolveRecipientLocale(
      { locale_preference: null, preferred_language: null },
      'it',
    );
    expect(fromTenant).toBe('it');
  });

  it('resolves templates by exact/base/en/default order', () => {
    const templates = [
      { locale: 'en', title_template: 'hello', body_template: 'body', body_html_template: null },
      { locale: 'de', title_template: 'hallo', body_template: 'text', body_html_template: null },
    ];

    expect(resolveTemplateForLocale(templates, 'de-ch').locale).toBe('de');
    expect(resolveTemplateForLocale(templates, 'fr').locale).toBe('en');
    expect(resolveTemplateForLocale(templates, 'de').template.title_template).toBe('hallo');
  });

  it('converts html to text and renders placeholders', () => {
    expect(toPlainTextFromHtml('<p>Hello <strong>world</strong></p>')).toBe('Hello world');
    expect(renderNotificationTemplate('Ticket {entity_number}', { entity_number: 'INC001' })).toBe('Ticket INC001');
  });

  it('HTML-escapes interpolated variables when rendering HTML templates', () => {
    const rendered = renderNotificationTemplate(
      '<p>Incident {title} by {actor}</p>',
      { title: '<img src=x onerror=alert(1)>', actor: 'Alice & "Bob"' },
      true,
    );
    expect(rendered).toBe('<p>Incident &lt;img src=x onerror=alert(1)&gt; by Alice &amp; &quot;Bob&quot;</p>');
  });

  it('appends the recipient-locale footer to notification email bodies', () => {
    const footer = renderEmailFooter([
      { locale: 'en', body_text: 'IT Service Desk', body_html: '<p>IT Service Desk</p>' },
      { locale: 'de', body_text: 'IT Service Desk DE', body_html: '<p>IT Service Desk DE</p>' },
    ], 'de');
    expect(appendEmailFooter({
      bodyText: 'Zugewiesen',
      bodyHtml: '<p>Zugewiesen</p>',
      footer,
    }).bodyText).toContain('IT Service Desk DE');
  });
});

