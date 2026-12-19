/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import { templateForLocale } from './constants';

const templates = [
  { locale: 'en', title_template: 'English', body_template: 'en', body_html_template: null },
  { locale: 'de', title_template: 'Deutsch', body_template: 'de', body_html_template: null },
];

describe('templateForLocale', () => {
  it('returns the exact recipient language', () => {
    expect(templateForLocale(templates, 'de')).toEqual({ template: templates[1], fallback: false });
  });

  it('falls back from a regional language to the base language', () => {
    expect(templateForLocale(templates, 'de-ch')).toEqual({ template: templates[1], fallback: true });
  });

  it('falls back to English when the recipient language is missing', () => {
    expect(templateForLocale(templates, 'fr')).toEqual({ template: templates[0], fallback: true });
  });
});
