/* SPDX-License-Identifier: AGPL-3.0-only */

import { normalizeLocale } from './notification-locale';

export const CATALOG_TRANSLATION_LOCALES = ['de', 'de-ch', 'fr', 'it'] as const;
export type CatalogTranslationLocale = (typeof CATALOG_TRANSLATION_LOCALES)[number];

const TRANSLATION_LOCALES = new Set<string>(CATALOG_TRANSLATION_LOCALES);

export type CatalogFormFieldLabels = {
  label?: string | null;
  placeholder?: string | null;
  helpText?: string | null;
  options?: Record<string, string> | null;
};

export type CatalogFormLabels = {
  fields?: Record<string, CatalogFormFieldLabels> | null;
};

export type CatalogTextTranslation = {
  locale: string;
  name?: string | null;
  short_description?: string | null;
  description?: string | null;
  form_labels?: CatalogFormLabels | null;
};

export function isCatalogTranslationLocale(value: string): value is CatalogTranslationLocale {
  return TRANSLATION_LOCALES.has(value);
}

function filled(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? value : null;
}

/** Exact locale, then base language. English is not a stored translation. */
export function catalogLocaleChain(requestedLocale: string): string[] {
  const normalized = normalizeLocale(requestedLocale);
  if (!normalized || normalized === 'en') return [];
  const chain = [normalized];
  const base = normalized.split('-')[0] || '';
  if (base && base !== normalized && base !== 'en') chain.push(base);
  return chain;
}

export function pickCatalogTranslation<T extends { locale: string }>(
  translations: T[],
  requestedLocale: string,
): T | undefined {
  const byLocale = new Map(translations.map((row) => [normalizeLocale(row.locale), row]));
  for (const locale of catalogLocaleChain(requestedLocale)) {
    const match = byLocale.get(locale);
    if (match) return match;
  }
  return undefined;
}

export function resolveCatalogText(
  canonical: string | null | undefined,
  translations: CatalogTextTranslation[],
  requestedLocale: string,
  field: 'name' | 'short_description' | 'description',
): string | null {
  const byLocale = new Map(translations.map((row) => [normalizeLocale(row.locale), row]));
  for (const locale of catalogLocaleChain(requestedLocale)) {
    const value = filled(byLocale.get(locale)?.[field]);
    if (value) return value;
  }
  return canonical ?? null;
}

type FormFieldLike = {
  name?: unknown;
  label?: unknown;
  placeholder?: unknown;
  helpText?: unknown;
  options?: unknown;
  option_labels?: unknown;
  [key: string]: unknown;
};

function fieldLabelsFor(
  translations: CatalogTextTranslation[],
  requestedLocale: string,
  fieldName: string,
): CatalogFormFieldLabels {
  const merged: CatalogFormFieldLabels = {};
  const byLocale = new Map(translations.map((row) => [normalizeLocale(row.locale), row]));
  // Apply base language first, then the exact locale, so a partial de-ch overlay keeps de text.
  for (const locale of [...catalogLocaleChain(requestedLocale)].reverse()) {
    const labels = byLocale.get(locale)?.form_labels?.fields?.[fieldName];
    if (!labels) continue;
    if (filled(labels.label)) merged.label = labels.label;
    if (filled(labels.placeholder)) merged.placeholder = labels.placeholder;
    if (filled(labels.helpText)) merged.helpText = labels.helpText;
    if (labels.options && typeof labels.options === 'object') {
      merged.options = { ...(merged.options || {}), ...labels.options };
    }
  }
  return merged;
}

export function overlayCatalogFormSchema(
  schema: unknown,
  translations: CatalogTextTranslation[],
  requestedLocale: string,
): { fields: FormFieldLike[] } {
  const fields = schema && typeof schema === 'object' && Array.isArray((schema as { fields?: unknown }).fields)
    ? ((schema as { fields: FormFieldLike[] }).fields)
    : [];
  return {
    fields: fields.map((field) => {
      const name = typeof field.name === 'string' ? field.name : '';
      if (!name) return { ...field };
      const labels = fieldLabelsFor(translations, requestedLocale, name);
      const next: FormFieldLike = { ...field };
      if (filled(labels.label)) next.label = labels.label;
      if (filled(labels.placeholder)) next.placeholder = labels.placeholder;
      if (filled(labels.helpText)) next.helpText = labels.helpText;
      if (labels.options && Array.isArray(field.options)) {
        const optionLabels: Record<string, string> = {};
        for (const option of field.options) {
          if (typeof option !== 'string') continue;
          const translated = filled(labels.options[option]);
          if (translated) optionLabels[option] = translated;
        }
        if (Object.keys(optionLabels).length > 0) next.option_labels = optionLabels;
      }
      return next;
    }),
  };
}
