/* SPDX-License-Identifier: AGPL-3.0-only */
import { useRef, useState } from 'react';
import { knowledge as knowledgeApi } from '../../api/client';
import { useAttachmentObjectUrls } from '../../hooks/useAttachmentObjectUrls';
import { renderMarkdown } from '../knowledge/knowledgeMarkdown';
import type { KnowledgeArticleDetail } from '../../api/client';
import { Card as UiCard, CardContent, CardHeader, CardTitle } from '../../components/ui/card';
import { SimilarIncidentsSection, KbSuggestionsSection, KnownErrorsSection, CorrelationHintsSection } from '../../components/IncidentSidebarSections';
import { useTranslations } from 'use-intl';
import type { IncidentDetailState } from './incidentDetailShared';

export function IncidentIntelligenceSidebar({ d }: { d: IncidentDetailState }) {
  const { similarIncidents, kbSuggestions, knownErrors, correlations, loadingSidebar, sidebarError, goTo, navigate } = d;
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
    <div className="min-w-0">
      <UiCard>
        <CardHeader>
          <CardTitle>{tIncidents('intelligentSidebar')}</CardTitle>
          <p className="text-xs text-gray-500">{tIncidents('intelligentSidebarDescription')}</p>
        </CardHeader>
        <CardContent className="space-y-5">
          {loadingSidebar && <div className="text-sm text-gray-500">{tIncidents('loadingRecommendations')}</div>}
          {sidebarError && <div className="text-sm text-red-600">{sidebarError}</div>}
          <KnownErrorsSection knownErrors={knownErrors} loading={loadingSidebar} />
          <CorrelationHintsSection hints={correlations} loading={loadingSidebar} />
          <SimilarIncidentsSection incidents={similarIncidents} loading={loadingSidebar} onGoTo={goTo} />
          <KbSuggestionsSection articles={kbSuggestions} loading={loadingSidebar} onPreview={openKnowledgePreview} />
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
                    dangerouslySetInnerHTML={{ __html: renderMarkdown(previewArticle.content || '', previewAttachmentUrls) }}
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
