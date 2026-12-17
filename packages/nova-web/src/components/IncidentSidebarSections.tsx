/* SPDX-License-Identifier: AGPL-3.0-only */
import { Link } from 'react-router';
import { useTranslations } from 'use-intl';
import type { CorrelationHint, SimilarIncident, KnowledgeSuggestion, KnownErrorSuggestion } from '../api/client';
import Badge from './Badge';

export function SimilarIncidentsSection({
  incidents,
  loading = false,
  onGoTo,
}: {
  incidents: SimilarIncident[];
  loading?: boolean;
  onGoTo?: (id: string) => void;
}) {
  const t = useTranslations('components.incidentSidebar');

  return (
    <section>
      <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-2">{t('similarIncidents')}</h4>
      <div className="space-y-2">
        {!loading && incidents.length === 0 && <p className="text-sm text-gray-400">{t('noSimilar')}</p>}
        {incidents.map((si) => {
          const inner = (
            <>
              <div className="flex items-center gap-2 mb-1">
                <span className="text-xs font-mono text-indigo-600">{si.number}</span>
                <Badge value={si.status} />
                <span className="ml-auto text-xs text-gray-400">{t('score', { score: si.similarity_score })}</span>
              </div>
              <p className="text-sm font-medium text-gray-900">{si.title}</p>
              <p className="text-xs text-gray-500 mt-1">{si.service_name || si.ci_display_name || si.ci_name || t('general')}</p>
            </>
          );
          return onGoTo ? (
            <button key={si.id} type="button" className="w-full text-left rounded-md border border-border bg-card p-3 hover:bg-muted" onClick={() => onGoTo(si.id)}>
              {inner}
            </button>
          ) : (
            <div key={si.id} className="rounded-md border border-border bg-card p-3">
              {inner}
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function KnownErrorsSection({
  knownErrors,
  loading = false,
}: {
  knownErrors: KnownErrorSuggestion[];
  loading?: boolean;
}) {
  const t = useTranslations('components.incidentSidebar');

  return (
    <section>
      <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-2">{t('knownErrors')}</h4>
      <div className="space-y-2">
        {!loading && knownErrors.length === 0 && <p className="text-sm text-gray-400">{t('noKnownErrors')}</p>}
        {knownErrors.map((ke) => (
          <Link
            key={ke.id}
            to={`/problems/${ke.problem_id}`}
            className="block rounded-md border border-amber-200 bg-amber-50/50 p-3 hover:bg-amber-50"
          >
            <div className="flex items-center gap-2 mb-1">
              <span className="text-xs font-mono text-amber-700">{ke.problem_number}</span>
              {ke.severity && <span className="text-xs text-gray-500">{ke.severity}</span>}
            </div>
            <p className="text-sm font-medium text-gray-900">{ke.title}</p>
            <p className="text-xs text-gray-600 mt-1 line-clamp-3">{ke.workaround}</p>
          </Link>
        ))}
      </div>
    </section>
  );
}

export function KbSuggestionsSection({
  articles,
  loading = false,
  onPreview,
}: {
  articles: KnowledgeSuggestion[];
  loading?: boolean;
  onPreview?: (id: string) => void;
}) {
  const t = useTranslations('components.incidentSidebar');

  return (
    <section>
      <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-2">{t('suggestedKnowledge')}</h4>
      <div className="space-y-2">
        {!loading && articles.length === 0 && <p className="text-sm text-gray-400">{t('noSuggestions')}</p>}
        {articles.map((article) => {
          const inner = (
            <>
              <div className="flex items-center gap-2 mb-1">
                <span className="text-xs font-mono text-indigo-600">{article.number}</span>
                {article.category_name && <span className="text-xs text-gray-500">{article.category_name}</span>}
                <span className="ml-auto text-xs text-gray-400">{t('score', { score: Number(article.suggestion_score || 0).toFixed(1) })}</span>
              </div>
              <p className="text-sm font-medium text-gray-900">{article.title}</p>
              {article.excerpt && <p className="text-xs text-gray-500 mt-1 line-clamp-3">{article.excerpt}</p>}
            </>
          );
          return onPreview ? (
            <button
              key={article.id}
              type="button"
              className="w-full text-left rounded-md border border-border bg-card p-3 hover:bg-muted"
              onClick={() => onPreview(article.id)}
            >
              {inner}
            </button>
          ) : (
            <Link
              key={article.id}
              to={`/knowledge?articleId=${article.id}`}
              className="block rounded-md border border-border bg-card p-3 hover:bg-muted"
            >
              {inner}
            </Link>
          );
        })}
      </div>
    </section>
  );
}

export function CorrelationHintsSection({
  hints,
  loading = false,
}: {
  hints: CorrelationHint[];
  loading?: boolean;
}) {
  const t = useTranslations('components.incidentSidebar');
  return (
    <section>
      <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-2">{t('correlations')}</h4>
      <div className="space-y-2">
        {!loading && hints.length === 0 && <p className="text-sm text-gray-400">{t('noCorrelations')}</p>}
        {hints.map((hint) => {
          const href = hint.relatedEntityType === 'change' && hint.relatedEntityId
            ? `/changes/${hint.relatedEntityId}`
            : hint.relatedEntityType === 'alert' && hint.relatedEntityId
              ? `/alerts/${hint.relatedEntityId}`
              : null;
          const body = (
            <>
              <p className="text-xs uppercase text-gray-400">{hint.source}</p>
              <p className="text-sm text-gray-900">{hint.summary}</p>
            </>
          );
          return href ? (
            <Link key={`${hint.source}-${hint.relatedEntityId}`} to={href} className="block rounded-md border border-border bg-card p-3 hover:bg-muted">{body}</Link>
          ) : (
            <div key={`${hint.source}-${hint.summary}`} className="rounded-md border border-border bg-card p-3">{body}</div>
          );
        })}
      </div>
    </section>
  );
}
