/* SPDX-License-Identifier: AGPL-3.0-only */
import { useTranslations } from 'use-intl';

export const CATALOG_EDITOR_LOCALES = ['en', 'de', 'de-ch', 'fr', 'it'] as const;
export type CatalogEditorLocale = (typeof CATALOG_EDITOR_LOCALES)[number];

export default function CatalogLocaleTabs({
  activeLocale,
  filledLocales,
  onSelect,
}: {
  activeLocale: CatalogEditorLocale;
  filledLocales: string[];
  onSelect: (locale: CatalogEditorLocale) => void;
}) {
  const t = useTranslations('pages.admin.catalogLocalization');
  const tLang = useTranslations('common.language');

  return (
    <div className="mb-4">
      <p className="text-xs font-medium text-gray-500 mb-2">{t('localesLabel')}</p>
      <div className="flex items-center gap-2 flex-wrap">
        {CATALOG_EDITOR_LOCALES.map((locale) => {
          const filled = locale === 'en' || filledLocales.includes(locale);
          return (
            <button
              key={locale}
              type="button"
              onClick={() => onSelect(locale)}
              className={`px-2.5 py-1 rounded-full text-xs border transition-colors ${
                activeLocale === locale
                  ? 'bg-primary text-primary-foreground border-primary'
                  : filled
                    ? 'bg-primary/10 text-primary border-primary/20'
                    : 'bg-white text-gray-500 border-gray-200'
              }`}
            >
              {tLang(locale)}
            </button>
          );
        })}
      </div>
    </div>
  );
}
