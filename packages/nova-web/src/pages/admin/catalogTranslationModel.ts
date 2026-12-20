/* SPDX-License-Identifier: AGPL-3.0-only */
import type { FormField, ServiceItemTranslation } from '../../api/client';
import type { CatalogEditorLocale } from './catalogEditorLocale';

export type ItemTranslationDraft = {
  locale: Exclude<CatalogEditorLocale, 'en'>;
  name: string;
  short_description: string;
  description: string;
  form_labels: NonNullable<ServiceItemTranslation['form_labels']>;
};

export function emptyItemTranslation(locale: ItemTranslationDraft['locale']): ItemTranslationDraft {
  return {
    locale,
    name: '',
    short_description: '',
    description: '',
    form_labels: { fields: {} },
  };
}

export function draftsFromItem(translations: ServiceItemTranslation[] | undefined): ItemTranslationDraft[] {
  return (translations || [])
    .filter((row): row is ServiceItemTranslation & { locale: ItemTranslationDraft['locale'] } =>
      row.locale === 'de' || row.locale === 'de-ch' || row.locale === 'fr' || row.locale === 'it',
    )
    .map((row) => ({
      locale: row.locale,
      name: row.name || '',
      short_description: row.short_description || '',
      description: row.description || '',
      form_labels: row.form_labels || { fields: {} },
    }));
}

export function copyEnglishIntoDraft(
  draft: ItemTranslationDraft,
  english: { name: string; short_description: string; description: string; fields: FormField[] },
): ItemTranslationDraft {
  const fields: NonNullable<ItemTranslationDraft['form_labels']['fields']> = {};
  for (const field of english.fields) {
    fields[field.name] = {
      label: field.label || '',
      placeholder: field.placeholder || '',
      helpText: field.helpText || '',
      options: Object.fromEntries((field.options || []).map((option) => [option, option])),
    };
  }
  return {
    ...draft,
    name: english.name,
    short_description: english.short_description,
    description: english.description,
    form_labels: { fields },
  };
}

export function serializeItemTranslations(drafts: ItemTranslationDraft[]): ServiceItemTranslation[] {
  return drafts
    .filter((draft) =>
      draft.name.trim()
      || draft.short_description.trim()
      || draft.description.trim()
      || Object.keys(draft.form_labels.fields || {}).length > 0,
    )
    .map((draft) => ({
      locale: draft.locale,
      name: draft.name.trim() || null,
      short_description: draft.short_description.trim() || null,
      description: draft.description.trim() || null,
      form_labels: draft.form_labels,
    }));
}
