/* SPDX-License-Identifier: AGPL-3.0-only */
import { useTranslations } from 'use-intl';
import type { KnowledgeArticle, KnowledgeBase, KnowledgeCategory } from '../../api/client';
import Card from '../../components/Card';
import Badge from '../../components/Badge';
import { useStatusLabel } from '@/i18n/hooks';

export type StatusFilter = 'all' | 'draft' | 'review' | 'published' | 'retired' | 'outdated';

export type KnowledgeForm = {
  title: string;
  content: string;
  category_id: string;
  assignment_group_id: string;
  owner_group_id: string;
  knowledge_base_id: string;
  valid_to: string;
  template_key: string;
  is_featured: boolean;
  status: KnowledgeArticle['status'];
};

const STATUS_FILTERS: StatusFilter[] = ['all', 'draft', 'review', 'published', 'retired', 'outdated'];

const inputCls = 'w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-ring focus:border-ring outline-hidden bg-white';

export function ArticleListPanel({
  articles,
  categories,
  bases,
  selectedBaseId,
  setSelectedBaseId,
  sort,
  setSort,
  total,
  offset,
  pageSize,
  setOffset,
  categoryLabelById,
  categoryCounts,
  filtered,
  isReadOnlyView,
  selectedId,
  selectedCategoryId,
  setSelectedCategoryId,
  search,
  setSearch,
  statusFilter,
  setStatusFilter,
  openArticle,
}: {
  articles: KnowledgeArticle[];
  categories: KnowledgeCategory[];
  bases: KnowledgeBase[];
  selectedBaseId: string;
  setSelectedBaseId: (id: string) => void;
  sort: string;
  setSort: (value: string) => void;
  total: number;
  offset: number;
  pageSize: number;
  setOffset: (value: number) => void;
  categoryLabelById: Map<string, string>;
  categoryCounts: { counts: Map<string, number>; uncategorized: number };
  filtered: KnowledgeArticle[];
  isReadOnlyView: boolean;
  selectedId: string | 'new' | null;
  selectedCategoryId: string;
  setSelectedCategoryId: (id: string) => void;
  search: string;
  setSearch: (value: string) => void;
  statusFilter: StatusFilter;
  setStatusFilter: (value: StatusFilter) => void;
  openArticle: (id: string) => void;
}) {
  const t = useTranslations('pages.knowledge');
  const tStates = useTranslations('common.states');
  const statusLabel = useStatusLabel();

  const categoryNavItem = (id: string, label: string, count: number) => {
    const isActive = selectedCategoryId === id;
    return (
      <button
        key={id}
        onClick={() => setSelectedCategoryId(id)}
        className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm transition-colors ${
          isActive
            ? 'bg-primary/10 text-primary font-medium'
            : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'
        }`}
      >
        <span className="truncate">{label}</span>
        <span className={`text-xs ml-2 shrink-0 ${isActive ? 'text-primary' : 'text-gray-400'}`}>{count}</span>
      </button>
    );
  };

  const renderCategoryTree = (parentId: string | null, depth: number) => (
    categories.filter((c) => (c.parent_id || null) === parentId).map((c) => (
      <div key={c.id} style={{ paddingLeft: depth * 12 }}>
        {categoryNavItem(c.id, c.name, categoryCounts.counts.get(c.id) || 0)}
        {renderCategoryTree(c.id, depth + 1)}
      </div>
    ))
  );

  return (
    <div className="lg:col-span-1 space-y-4">

      <Card>
        <h3 className="font-semibold text-gray-900 mb-3">{t('knowledgeBases')}</h3>
        <div className="space-y-0.5">
          <button
            onClick={() => setSelectedBaseId('all')}
            className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm ${selectedBaseId === 'all' ? 'bg-primary/10 text-primary font-medium' : 'text-gray-600 hover:bg-gray-50'}`}
          >
            <span>{t('allKnowledgeBases')}</span>
            <span className="text-xs">{total}</span>
          </button>
          {bases.map((base) => (
            <button
              key={base.id}
              onClick={() => setSelectedBaseId(base.id)}
              className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm transition-colors ${
                selectedBaseId === base.id ? 'bg-primary/10 text-primary font-medium' : 'text-gray-600 hover:bg-gray-50'
              }`}
            >
              <span className="truncate">{base.name}</span>
            </button>
          ))}
        </div>
      </Card>

      {/* Categories */}
      <Card>
        <h3 className="font-semibold text-gray-900 mb-3">{t('categories')}</h3>
        <div className="space-y-0.5">
          {categoryNavItem('all', t('allCategories'), total)}
          {renderCategoryTree(null, 0)}
          {categoryNavItem('uncategorized', t('uncategorized'), categoryCounts.uncategorized)}
        </div>
      </Card>

      {/* Article list */}
      <Card>
        <div className="space-y-3">
          {/* Search */}
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('searchPlaceholder')}
            className={inputCls}
          />
          <select value={sort} onChange={(e) => setSort(e.target.value)} className={inputCls}>
            <option value="updated">{t('sortUpdated')}</option>
            <option value="views">{t('sortViews')}</option>
            <option value="relevance">{t('sortRelevance')}</option>
          </select>
          {articles.some((a) => a.is_featured) && (
            <div className="space-y-1">
              <p className="text-xs font-medium text-gray-500">{t('featured')}</p>
              {articles.filter((a) => a.is_featured).map((a) => (
                <button
                  key={`featured-${a.id}`}
                  onClick={() => openArticle(a.id)}
                  className="w-full text-left px-3 py-1.5 rounded-lg text-sm text-primary hover:bg-primary/10"
                >
                  {a.title}
                </button>
              ))}
            </div>
          )}

          {!isReadOnlyView && (
            <div className="flex flex-wrap gap-1.5">
              {STATUS_FILTERS.map((s) => (
                <button
                  key={s}
                  onClick={() => setStatusFilter(s)}
                  className={`px-2.5 py-0.5 rounded-full text-xs font-medium transition-colors ${
                    statusFilter === s
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                  }`}
                >
                  {s === 'all' ? tStates('all') : statusLabel(s)}
                </button>
              ))}
            </div>
          )}

          <div className="space-y-1 max-h-[55vh] overflow-y-auto -mx-1 px-1">
            {filtered.length === 0 ? (
              <p className="text-sm text-gray-400 text-center py-8">{t('noArticles')}</p>
            ) : (
              filtered.map((a) => (
                <button
                  key={a.id}
                  onClick={() => openArticle(a.id)}
                  className={`w-full text-left px-3 py-2.5 rounded-lg border transition-colors ${
                    selectedId === a.id
                      ? 'border-primary/30 bg-primary/10'
                      : 'border-transparent hover:bg-gray-50'
                  }`}
                >
                  <div className="flex items-center gap-2 mb-0.5">
                    <span className="text-xs text-gray-400 font-mono">{a.number}</span>
                    <Badge value={a.status} />
                  </div>
                  <p className={`text-sm font-medium truncate ${selectedId === a.id ? 'text-primary' : 'text-gray-900'}`}>
                    {a.title}
                  </p>
                  {a.category_id && (
                    <p className="text-xs text-gray-400 mt-0.5 truncate">
                      {categoryLabelById.get(a.category_id) || a.category_name}
                    </p>
                  )}
                </button>
              ))
            )}
          </div>
          {total > pageSize && (
            <div className="flex items-center justify-between text-xs text-gray-500">
              <button
                type="button"
                disabled={offset === 0}
                onClick={() => setOffset(Math.max(0, offset - pageSize))}
                className="text-primary disabled:text-gray-300"
              >
                {t('previousPage')}
              </button>
              <span>{offset + 1}–{Math.min(offset + pageSize, total)} / {total}</span>
              <button
                type="button"
                disabled={offset + pageSize >= total}
                onClick={() => setOffset(offset + pageSize)}
                className="text-primary disabled:text-gray-300"
              >
                {t('nextPage')}
              </button>
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
