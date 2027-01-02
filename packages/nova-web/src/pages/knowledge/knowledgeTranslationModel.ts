/* SPDX-License-Identifier: AGPL-3.0-only */
import type { KnowledgeArticleTranslation } from '../../api/client';
import { CATALOG_EDITOR_LOCALES, type CatalogEditorLocale } from '../admin/catalogEditorLocale';

export type KnowledgeEditorLocale = CatalogEditorLocale;
export const KNOWLEDGE_EDITOR_LOCALES = CATALOG_EDITOR_LOCALES;

export type ArticleTranslationDraft = {
  locale: Exclude<KnowledgeEditorLocale, 'en'>;
  title: string;
  content: string;
};

export function draftsFromArticle(translations: KnowledgeArticleTranslation[] | undefined): ArticleTranslationDraft[] {
  return (translations || [])
    .filter((row): row is KnowledgeArticleTranslation & { locale: ArticleTranslationDraft['locale'] } =>
      row.locale === 'de' || row.locale === 'de-ch' || row.locale === 'fr' || row.locale === 'it',
    )
    .map((row) => ({
      locale: row.locale,
      title: row.title || '',
      content: row.content || '',
    }));
}

export function serializeArticleTranslations(drafts: ArticleTranslationDraft[]): KnowledgeArticleTranslation[] {
  return drafts
    .filter((draft) => draft.title.trim() || draft.content.trim())
    .map((draft) => ({
      locale: draft.locale,
      title: draft.title.trim() || null,
      content: draft.content.trim() || null,
    }));
}

export function emptyArticleTranslation(locale: ArticleTranslationDraft['locale']): ArticleTranslationDraft {
  return { locale, title: '', content: '' };
}
