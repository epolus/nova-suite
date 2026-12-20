/* SPDX-License-Identifier: AGPL-3.0-only */
import { useEffect, useState } from 'react';
import { useTranslations } from 'use-intl';
import type { Category, CategoryTranslation } from '../../api/client';
import CatalogLocaleTabs from './CatalogLocaleTabs';
import type { CatalogEditorLocale } from './catalogEditorLocale';

type Draft = { locale: Exclude<CatalogEditorLocale, 'en'>; name: string; description: string };

function draftsFrom(category: Category | null): Draft[] {
  return (category?.translations || [])
    .filter((row): row is CategoryTranslation & { locale: Draft['locale'] } =>
      row.locale === 'de' || row.locale === 'de-ch' || row.locale === 'fr' || row.locale === 'it',
    )
    .map((row) => ({
      locale: row.locale,
      name: row.name || '',
      description: row.description || '',
    }));
}

function serializeCategoryTranslations(drafts: Draft[]): CategoryTranslation[] {
  return drafts
    .filter((draft) => draft.name.trim() || draft.description.trim())
    .map((draft) => ({
      locale: draft.locale,
      name: draft.name.trim() || null,
      description: draft.description.trim() || null,
    }));
}

export default function CategoryTranslationEditor({
  category,
  englishName,
  englishDescription,
  onChange,
}: {
  category: Category | null;
  englishName: string;
  englishDescription: string;
  onChange: (translations: CategoryTranslation[]) => void;
}) {
  const t = useTranslations('pages.admin.catalogLocalization');
  const tFields = useTranslations('common.fields');
  const [activeLocale, setActiveLocale] = useState<CatalogEditorLocale>('en');
  const [drafts, setDrafts] = useState<Draft[]>(() => draftsFrom(category));

  useEffect(() => {
    onChange(serializeCategoryTranslations(drafts));
  }, [drafts, onChange]);

  const draft = drafts.find((row) => row.locale === activeLocale);

  return (
    <div className="pt-2">
      <CatalogLocaleTabs
        activeLocale={activeLocale}
        filledLocales={drafts.map((row) => row.locale)}
        onSelect={setActiveLocale}
      />
      {activeLocale !== 'en' && !draft && (
        <button
          type="button"
          onClick={() => setDrafts([...drafts, { locale: activeLocale, name: '', description: '' }])}
          className="px-3 py-1.5 text-sm text-primary border border-primary/30 rounded-lg"
        >
          {t('addTranslation')}
        </button>
      )}
      {activeLocale !== 'en' && draft && (
        <div className="space-y-2">
          <div className="flex gap-3">
            <button
              type="button"
              className="text-xs text-primary hover:underline"
              onClick={() => setDrafts(drafts.map((row) => (
                row.locale === draft.locale
                  ? { ...row, name: englishName, description: englishDescription }
                  : row
              )))}
            >
              {t('copyEnglish')}
            </button>
            <button
              type="button"
              className="text-xs text-red-600 hover:underline"
              onClick={() => {
                setDrafts(drafts.filter((row) => row.locale !== draft.locale));
                setActiveLocale('en');
              }}
            >
              {t('removeLocale')}
            </button>
          </div>
          <label className="block text-xs font-medium text-gray-500">{tFields('name')}</label>
          <input
            value={draft.name}
            onChange={(e) => setDrafts(drafts.map((row) => row.locale === draft.locale ? { ...row, name: e.target.value } : row))}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
          />
          <label className="block text-xs font-medium text-gray-500">{tFields('description')}</label>
          <textarea
            value={draft.description}
            onChange={(e) => setDrafts(drafts.map((row) => row.locale === draft.locale ? { ...row, description: e.target.value } : row))}
            rows={3}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
          />
        </div>
      )}
    </div>
  );
}
