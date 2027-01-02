/* SPDX-License-Identifier: AGPL-3.0-only */
import { useCallback, useState } from 'react';
import type { KnowledgeArticleTranslation } from '../../api/client';
import {
  draftsFromArticle,
  serializeArticleTranslations,
  type ArticleTranslationDraft,
  type KnowledgeEditorLocale,
} from './knowledgeTranslationModel';

export function useKnowledgeArticleTranslations() {
  const [translations, setTranslations] = useState<ArticleTranslationDraft[]>([]);
  const [baselineTranslations, setBaselineTranslations] = useState<ArticleTranslationDraft[]>([]);
  const [activeLocale, setActiveLocale] = useState<KnowledgeEditorLocale>('en');

  const resetTranslations = useCallback(() => {
    setTranslations([]);
    setBaselineTranslations([]);
    setActiveLocale('en');
  }, []);

  const applyTranslations = useCallback((rows: KnowledgeArticleTranslation[] | undefined) => {
    const next = draftsFromArticle(rows);
    setTranslations(next);
    setBaselineTranslations(next);
    setActiveLocale('en');
  }, []);

  const markTranslationsSaved = useCallback(() => {
    setBaselineTranslations(translations);
  }, [translations]);

  const translationsDirty = JSON.stringify(serializeArticleTranslations(translations))
    !== JSON.stringify(serializeArticleTranslations(baselineTranslations));

  return {
    translations,
    setTranslations,
    activeLocale,
    setActiveLocale,
    resetTranslations,
    applyTranslations,
    markTranslationsSaved,
    translationsDirty,
    serializedTranslations: serializeArticleTranslations(translations),
  };
}
