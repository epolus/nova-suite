/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import de from './messages/de.json';
import deCh from './messages/de-ch.json';
import en from './messages/en.json';
import fr from './messages/fr.json';
import itMessages from './messages/it.json';

type Dict = Record<string, unknown>;

function flatten(value: unknown, prefix = '', out = new Map<string, string>()): Map<string, string> {
  if (typeof value === 'string') {
    out.set(prefix, value);
    return out;
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const [key, child] of Object.entries(value as Dict)) {
      flatten(child, prefix ? `${prefix}.${key}` : key, out);
    }
  }
  return out;
}

function placeholders(text: string): string[] {
  return [...text.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((match) => match[1]!).sort();
}

const catalogs = {
  de,
  'de-ch': deCh,
  fr,
  it: itMessages,
} as const;

describe('locale key and placeholder parity', () => {
  const english = flatten(en);

  for (const [locale, catalog] of Object.entries(catalogs)) {
    it(`${locale} matches English keys and placeholders`, () => {
      const localized = flatten(catalog);
      const missing = [...english.keys()].filter((key) => !localized.has(key));
      const extra = [...localized.keys()].filter((key) => !english.has(key));
      const mismatched = [...english.entries()]
        .filter(([key, text]) => localized.has(key) && placeholders(text).join(',') !== placeholders(localized.get(key)!).join(','))
        .map(([key]) => key);
      expect({ missing, extra, mismatched }).toEqual({ missing: [], extra: [], mismatched: [] });
    });
  }

  it('uses the English dashboard name placeholder in French', () => {
    expect(flatten(fr).get('pages.dashboard.welcomeBack') ?? flatten(fr).get([...flatten(fr).keys()].find((key) => key.endsWith('welcomeBack')) ?? '')).toContain('{name}');
  });
});
