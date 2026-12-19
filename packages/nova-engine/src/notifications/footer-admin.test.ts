/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import { AppError } from '../middleware/errorHandler';
import { normalizeFooterMode, normalizeFooterTemplates } from './footer-admin';

describe('notification footer admin validation', () => {
  it('defaults missing footer mode to tenant_default', () => {
    expect(normalizeFooterMode(undefined)).toBe('tenant_default');
    expect(normalizeFooterMode('none')).toBe('none');
    expect(normalizeFooterMode('specific')).toBe('specific');
  });

  it('rejects unknown footer modes', () => {
    expect(() => normalizeFooterMode('digest')).toThrow(AppError);
  });

  it('requires an English footer template with body text or html', () => {
    expect(normalizeFooterTemplates([
      { locale: 'en', body_text: 'IT Service Desk', body_html: null },
      { locale: 'fr', body_text: 'Centre de services IT', body_html: '<p>Centre</p>' },
    ])).toHaveLength(2);

    expect(() => normalizeFooterTemplates([
      { locale: 'fr', body_text: 'Centre de services IT' },
    ])).toThrow(AppError);

    expect(() => normalizeFooterTemplates([
      { locale: 'en', body_text: '', body_html: '' },
    ])).toThrow(AppError);
  });
});
