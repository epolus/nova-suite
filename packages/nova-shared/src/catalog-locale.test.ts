/* SPDX-License-Identifier: AGPL-3.0-only */

import { describe, expect, it } from 'vitest';
import {
  overlayCatalogFormSchema,
  pickCatalogTranslation,
  resolveCatalogText,
} from './catalog-locale';

const translations = [
  { locale: 'de', name: 'Laptop', short_description: 'Neuer Laptop', description: null },
  { locale: 'fr', name: 'Ordinateur', short_description: null, description: 'Portable' },
];

describe('catalog locale fallback', () => {
  it('uses the exact locale', () => {
    expect(resolveCatalogText('New laptop', translations, 'de', 'name')).toBe('Laptop');
  });

  it('falls back from de-ch to de', () => {
    expect(pickCatalogTranslation(translations, 'de-ch')?.locale).toBe('de');
    expect(resolveCatalogText('New laptop', translations, 'de-ch', 'name')).toBe('Laptop');
  });

  it('falls back to English when a field is missing', () => {
    expect(resolveCatalogText('A portable computer', translations, 'de', 'description')).toBe('A portable computer');
    expect(resolveCatalogText('Short', translations, 'fr', 'short_description')).toBe('Short');
  });

  it('falls back to English for an unknown locale', () => {
    expect(resolveCatalogText('New laptop', translations, 'es', 'name')).toBe('New laptop');
    expect(resolveCatalogText('New laptop', translations, 'en', 'name')).toBe('New laptop');
  });

  it('overlays form labels and keeps canonical option values', () => {
    const schema = overlayCatalogFormSchema(
      {
        fields: [
          {
            name: 'os_preference',
            label: 'Operating System',
            type: 'select',
            options: ['Windows 11', 'macOS'],
          },
        ],
      },
      [{
        locale: 'de',
        form_labels: {
          fields: {
            os_preference: {
              label: 'Betriebssystem',
              options: { 'Windows 11': 'Windows 11 DE' },
            },
          },
        },
      }],
      'de-ch',
    );
    expect(schema.fields[0]?.label).toBe('Betriebssystem');
    expect(schema.fields[0]?.options).toEqual(['Windows 11', 'macOS']);
    expect(schema.fields[0]?.option_labels).toEqual({ 'Windows 11': 'Windows 11 DE' });
  });

  it('keeps canonical option values for a localized submit', () => {
    const schema = overlayCatalogFormSchema(
      {
        fields: [{
          name: 'os_preference',
          type: 'select',
          options: ['Windows 11', 'macOS'],
        }],
      },
      [{
        locale: 'de',
        form_labels: {
          fields: {
            os_preference: { options: { 'Windows 11': 'Windows 11 DE', macOS: 'macOS DE' } },
          },
        },
      }],
      'de',
    );
    const field = schema.fields[0]!;
    const displayed = field.option_labels?.['Windows 11'];
    const submitted = (field.options as string[]).find((option) => (field.option_labels?.[option] || option) === displayed);
    expect(displayed).toBe('Windows 11 DE');
    expect(submitted).toBe('Windows 11');
    expect((field.options as string[]).includes(submitted!)).toBe(true);
  });
});
