/* SPDX-License-Identifier: AGPL-3.0-only */
import { useRef, useState } from 'react';
import type { NavigateFunction } from 'react-router';
import { knowledge as knowledgeApi } from '../../api/client';
import { useAttachmentObjectUrls } from '../../hooks/useAttachmentObjectUrls';
import type { KnowledgeArticleDetail, SimilarIncident, KnowledgeSuggestion, KnownErrorSuggestion } from '../../api/client';
import { Card as UiCard, CardContent, CardHeader, CardTitle } from '../../components/ui/card';
import { SimilarIncidentsSection, KbSuggestionsSection, KnownErrorsSection } from '../../components/IncidentSidebarSections';
import { useTranslations } from 'use-intl';
import { renderMarkdown } from '../knowledge/knowledgeMarkdown';

export function NewIncidentSidebar({
  similarIncidents,
  kbSuggestions,
  knownErrors,
  loadingSidebar,
  navigate,
}: {
  similarIncidents: SimilarIncident[];
  kbSuggestions: KnowledgeSuggestion[];
  knownErrors: KnownErrorSuggestion[];
  loadingSidebar: boolean;
  navigate: NavigateFunction;
}) {
  const tIncidents = useTranslations('pages.incidents');
  const tActions = useTranslations('common.actions');

  const [previewArticle, setPreviewArticle] = useState<KnowledgeArticleDetail | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const previewAttachmentUrls = useAttachmentObjectUrls(previewArticle?.content || '');
  const previewSeq = useRef(0);

  const openKnowledgePreview = async (articleId: string) => {
    const seq = ++previewSeq.current;
    setPreviewError('');
    setPreviewLoading(true);
    try {
      const article = await knowledgeApi.article(articleId);
      if (seq !== previewSeq.current) return;
      setPreviewArticle(article);
    } catch (err: unknown) {
      if (seq !== previewSeq.current) return;
      setPreviewArticle(null);
      setPreviewError(err instanceof Error ? err.message : tIncidents('articlePreviewFailed'));
    } finally {
      if (seq === previewSeq.current) setPreviewLoading(false);
    }
  };

  return (
    <div className="mt-6 xl:mt-0 xl:w-[320px] xl:shrink-0">
      <UiCard>
        <CardHeader>
          <CardTitle>{tIncidents('intelligentSidebar')}</CardTitle>
          <p className="text-xs text-gray-500">{tIncidents('intelligentSidebarDescription')}</p>
        </CardHeader>
        <CardContent className="space-y-5">
          {loadingSidebar && <div className="text-sm text-gray-500">{tIncidents('loadingRecommendations')}</div>}
          <KnownErrorsSection knownErrors={knownErrors} />
          <SimilarIncidentsSection incidents={similarIncidents} />
          <KbSuggestionsSection articles={kbSuggestions} onPreview={openKnowledgePreview} />
          {(previewLoading || previewError || previewArticle) && (
            <section className="rounded-md border border-primary/30 bg-primary/10 p-3">
              <div className="flex items-center justify-between gap-2 mb-2">
                <h5 className="text-xs font-semibold uppercase tracking-wide text-primary">{tIncidents('knowledgePreview')}</h5>
                <button
                  type="button"
                  onClick={() => { setPreviewArticle(null); setPreviewError(''); }}
                  className="text-xs text-primary hover:text-primary/80"
                >
                  {tActions('close')}
                </button>
              </div>
              {previewLoading && <p className="text-sm text-gray-500">{tIncidents('loadingArticle')}</p>}
              {previewError && <p className="text-sm text-red-600">{previewError}</p>}
              {previewArticle && !previewLoading && (
                <div className="space-y-2">
                  <p className="text-xs font-mono text-primary">{previewArticle.number}</p>
                  <p className="text-sm font-semibold text-gray-900">{previewArticle.title}</p>
                  <div
                    className="text-xs text-gray-700 max-h-44 overflow-y-auto prose prose-sm max-w-none"
                    dangerouslySetInnerHTML={{ __html: renderMarkdown(previewArticle.content || tIncidents('noContent'), previewAttachmentUrls) }}
                  />
                  <button
                    type="button"
                    onClick={() => navigate(`/knowledge?articleId=${previewArticle.id}`)}
                    className="text-xs font-medium text-primary hover:text-primary"
                  >
                    {tIncidents('openFullArticle')}
                  </button>
                </div>
              )}
            </section>
          )}
        </CardContent>
      </UiCard>
    </div>
  );
}
