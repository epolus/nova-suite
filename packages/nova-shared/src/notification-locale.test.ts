/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import {
  normalizeLocale,
  renderNotificationTemplate,
  resolveRecipientLocale,
  resolveTemplateForLocale,
  toPlainTextFromHtml,
} from './notification-locale';
import { renderSystemNotification, renderSystemNotificationRef } from './notification-messages';
import { appendEmailFooter, renderEmailFooter } from './notification-footer';

describe('notification locale helpers', () => {
  it('normalizes locale with base fallback', () => {
    expect(normalizeLocale('DE-CH')).toBe('de-ch');
    expect(normalizeLocale('de-at')).toBe('de');
    expect(normalizeLocale('xx')).toBe('');
  });

  it('resolves recipient locale with fallback chain', () => {
    expect(resolveRecipientLocale(
      { locale_preference: 'fr', preferred_language: 'de' },
      'it',
    )).toBe('fr');
    expect(resolveRecipientLocale(
      { locale_preference: null, preferred_language: 'de-ch' },
      'it',
    )).toBe('de-ch');
    expect(resolveRecipientLocale(
      { locale_preference: null, preferred_language: null },
      'it',
    )).toBe('it');
  });

  it('resolves templates by exact/base/en/default order', () => {
    const templates = [
      { locale: 'en', title_template: 'hello' },
      { locale: 'de', title_template: 'hallo' },
    ];
    expect(resolveTemplateForLocale(templates, 'de-ch').locale).toBe('de');
    expect(resolveTemplateForLocale(templates, 'fr').locale).toBe('en');
    expect(resolveTemplateForLocale(templates, 'de').template.title_template).toBe('hallo');
  });

  it('renders placeholders and converts html to text', () => {
    expect(toPlainTextFromHtml('<p>Hello <strong>world</strong></p>')).toBe('Hello world');
    expect(toPlainTextFromHtml('<p>Hello')).toBe('Hello');
    expect(toPlainTextFromHtml('<p Hello')).toBe('<p Hello');
    expect(toPlainTextFromHtml(`${'<'.repeat(2000)}world`)).toBe(`${'<'.repeat(2000)}world`);
    expect(renderNotificationTemplate('Ticket {entity_number}', { entity_number: 'INC001' })).toBe('Ticket INC001');
    expect(renderNotificationTemplate(
      '<p>Incident {title} by {actor}</p>',
      { title: '<img src=x onerror=alert(1)>', actor: 'Alice & "Bob"' },
      true,
    )).toBe('<p>Incident &lt;img src=x onerror=alert(1)&gt; by Alice &amp; &quot;Bob&quot;</p>');
  });
});

describe('system notification catalog', () => {
  it('renders localized copy with fallback', () => {
    expect(renderSystemNotification('mention.journal', 'fr')).toBe(
      'Vous avez été mentionné dans une entrée de journal',
    );
    expect(renderSystemNotification('ops.inactivity', 'de-ch', { number: 'INC0001' })).toBe(
      'INC0001: keine aktuelle Aktualisierung',
    );
    expect(renderSystemNotificationRef({
      key: 'sla.resolution_breach',
      vars: { number: 'INC0001', title: 'Printer' },
      extra: { key: 'sla.priority_escalated', vars: { priority: '2' } },
    }, 'en')).toBe('Resolution SLA BREACHED: INC0001 "Printer". Priority escalated to P2.');
  });
});

describe('email footer helpers', () => {
  it('appends localized footer text and html', () => {
    const footer = renderEmailFooter([
      { locale: 'en', body_text: 'IT Service Desk', body_html: '<p>IT Service Desk</p>' },
      { locale: 'fr', body_text: 'Centre de services IT', body_html: '<p>Centre de services IT</p>' },
    ], 'fr');
    expect(footer?.text).toBe('Centre de services IT');
    expect(appendEmailFooter({
      bodyText: 'Incident assigned',
      bodyHtml: '<p>Incident assigned</p>',
      footer,
    })).toEqual({
      bodyText: 'Incident assigned\n\nCentre de services IT',
      bodyHtml: '<p>Incident assigned</p>\n<p>Centre de services IT</p>',
    });
  });

  it('leaves html unchanged when the rule body is text-only', () => {
    const footer = renderEmailFooter([
      { locale: 'en', body_text: 'Footer', body_html: '<p>Footer</p>' },
    ], 'en');
    expect(appendEmailFooter({
      bodyText: 'Body',
      bodyHtml: null,
      footer,
    })).toEqual({
      bodyText: 'Body\n\nFooter',
      bodyHtml: null,
    });
  });
});
