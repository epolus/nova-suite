/* SPDX-License-Identifier: AGPL-3.0-only */

import { describe, expect, it } from 'vitest';
import { overlayItem, normalizeItemTranslations } from './localization';

describe('catalog localization overlay', () => {
  it('returns localized item text and canonical form option values', () => {
    const item = overlayItem(
      {
        id: 'item-1',
        category_id: 'cat-1',
        name: 'New laptop',
        short_description: 'Standard laptop',
        description: 'A work laptop',
        category_name: 'Hardware',
        form_schema: {
          fields: [{ name: 'os_preference', label: 'Operating System', options: ['Windows 11', 'macOS'] }],
        },
      },
      [{
        locale: 'de',
        name: 'Neuer Laptop',
        short_description: null,
        description: 'Ein Arbeitslaptop',
        form_labels: {
          fields: {
            os_preference: {
              label: 'Betriebssystem',
              options: { 'Windows 11': 'Windows 11' },
            },
          },
        },
      }],
      [{ locale: 'de', name: 'Hardware DE', description: null }],
      'de-ch',
    );

    expect(item.name).toBe('Neuer Laptop');
    expect(item.short_description).toBe('Standard laptop');
    expect(item.description).toBe('Ein Arbeitslaptop');
    expect(item.category_name).toBe('Hardware DE');
    const field = (item.form_schema as { fields: Array<{ label: string; options: string[] }> }).fields[0];
    expect(field?.label).toBe('Betriebssystem');
    expect(field?.options).toEqual(['Windows 11', 'macOS']);
  });

  it('rejects English and unknown locales on write', () => {
    expect(() => normalizeItemTranslations([{ locale: 'en', name: 'Laptop' }])).toThrow(/unsupported catalog locale/);
    expect(() => normalizeItemTranslations([{ locale: 'es', name: 'Laptop' }])).toThrow(/unsupported catalog locale/);
  });
});
