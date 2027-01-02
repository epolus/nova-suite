/* SPDX-License-Identifier: AGPL-3.0-only */
import { useTranslations } from 'use-intl';
import PageHeader from '../../components/PageHeader';
import Spinner from '../../components/Spinner';
import { Button } from '../../components/ui/button';
import UnsavedChangesDialog from '../../components/ui/UnsavedChangesDialog';
import { useAuth } from '../../context/AuthContext';
import { hasKnowledgeRole } from '../../utils/roles';
import { ArticleListPanel } from './knowledgeSections';
import { ArticleEditorPanel } from './ArticleEditorPanel';
import { useKnowledgePage } from './useKnowledgePage';
import { knowledge } from '../../api/client';

export default function KnowledgePage() {
  const t = useTranslations('pages.knowledge');
  const { user } = useAuth();
  const canManageKnowledge = hasKnowledgeRole(user?.roles);
  const page = useKnowledgePage(t, canManageKnowledge);

  if (page.loading && page.articles.length === 0 && !page.selectedId) return <Spinner />;

  return (
    <>
      <UnsavedChangesDialog
        open={page.unsavedDialogOpen || page.switchDialogOpen}
        saving={page.unsavedDialogSaving}
        onStay={page.switchDialogOpen ? page.stayOnArticle : page.stayOnPage}
        onLeave={page.switchDialogOpen ? page.completeArticleSwitch : page.leaveWithoutSaving}
        onSaveAndLeave={page.switchDialogOpen
          ? async () => {
            const saved = await page.handleSave();
            if (saved) page.completeArticleSwitch();
          }
          : page.saveAndLeave}
      />
      <PageHeader
        title={page.isReadOnlyView ? t('titleEss') : t('title')}
        description={page.isReadOnlyView ? t('descriptionEss') : t('descriptionAgent')}
        action={
          !page.isReadOnlyView ? (
            <Button onClick={page.openNew}>
              + {t('newArticle')}
            </Button>
          ) : undefined
        }
      />

      {!page.isReadOnlyView && page.usage && (
        <div className="mb-4 grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
          <div className="rounded-lg border border-gray-200 px-3 py-2">{t('usagePublished')}: {page.usage.by_status.find((row) => row.status === 'published')?.count || 0}</div>
          <div className="rounded-lg border border-gray-200 px-3 py-2">{t('usageDraft')}: {page.usage.by_status.find((row) => row.status === 'draft')?.count || 0}</div>
          <div className="rounded-lg border border-gray-200 px-3 py-2">{t('usageViews')}: {page.usage.views}</div>
          <div className="rounded-lg border border-gray-200 px-3 py-2">{t('usageHelpful')}: {page.usage.helpful}/{page.usage.helpful + page.usage.not_helpful}</div>
          <div className="rounded-lg border border-gray-200 px-3 py-2">{t('usageUnviewed')}: {page.usage.unviewed_published}</div>
          <div className="rounded-lg border border-gray-200 px-3 py-2">{t('usageGaps')}: {page.usage.open_gaps}</div>
          <div className="rounded-lg border border-gray-200 px-3 py-2">{t('usageEmptySearches')}: {page.usage.empty_searches_30d}</div>
        </div>
      )}
      {!page.isReadOnlyView && page.gaps.length > 0 && (
        <div className="mb-4 rounded-lg border border-gray-200 p-3">
          <h3 className="font-semibold text-gray-900 mb-2">{t('knowledgeGaps')}</h3>
          <div className="space-y-2">
            {page.gaps.slice(0, 8).map((gap) => (
              <div key={gap.id} className="flex items-center justify-between gap-3 text-sm">
                <span className="truncate">{gap.title}{gap.incident_number ? ` · ${gap.incident_number}` : ''}</span>
                <div className="flex items-center gap-2">
                  {gap.article_id ? (
                    <Button size="sm" variant="outline" onClick={() => page.openArticle(String(gap.article_id))}>{gap.article_number || t('openArticle')}</Button>
                  ) : (
                    <Button size="sm" variant="outline" onClick={() => knowledge.articleFromGap(gap.id).then((created) => page.openArticle(created.id))}>
                      {t('createFromGap')}
                    </Button>
                  )}
                  <Button size="sm" variant="outline" onClick={() => knowledge.updateGap(gap.id, { status: 'closed' }).then(() => page.load())}>{t('closeGap')}</Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      {!page.isReadOnlyView && page.feedbackQueue.length > 0 && (
        <div className="mb-4 rounded-lg border border-gray-200 p-3">
          <h3 className="font-semibold text-gray-900 mb-2">{t('feedbackQueue')}</h3>
          <div className="space-y-2">
            {page.feedbackQueue.slice(0, 8).map((item) => (
              <div key={item.id} className="flex items-center justify-between gap-3 text-sm">
                <button className="truncate text-left text-primary" onClick={() => item.article_id && page.openArticle(item.article_id)}>
                  {item.number} · {item.kind}: {item.body}
                </button>
                <Button size="sm" variant="outline" onClick={() => knowledge.resolveFeedback(item.id).then(() => page.load())}>{t('resolveFeedback')}</Button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 items-start">
        <ArticleListPanel
          articles={page.articles}
          categories={page.categories}
          bases={page.bases}
          selectedBaseId={page.selectedBaseId}
          setSelectedBaseId={page.setSelectedBaseId}
          sort={page.sort}
          setSort={page.setSort}
          total={page.total}
          offset={page.offset}
          pageSize={page.pageSize}
          setOffset={page.setOffset}
          categoryLabelById={page.categoryLabelById}
          categoryCounts={page.categoryCounts}
          filtered={page.filtered}
          isReadOnlyView={page.isReadOnlyView}
          selectedId={page.selectedId}
          selectedCategoryId={page.selectedCategoryId}
          setSelectedCategoryId={page.setSelectedCategoryId}
          search={page.search}
          setSearch={page.setSearch}
          statusFilter={page.statusFilter}
          setStatusFilter={page.setStatusFilter}
          openArticle={page.openArticle}
        />

        <ArticleEditorPanel
          selectedId={page.selectedId}
          selected={page.selected}
          articleLoading={page.articleLoading}
          onClearSelection={page.clearSelectedArticle}
          form={page.form}
          setForm={page.setForm}
          translations={page.translations}
          setTranslations={page.setTranslations}
          activeLocale={page.activeLocale}
          setActiveLocale={page.setActiveLocale}
          isReadOnlyView={page.isReadOnlyView && !page.canEditSelected}
          isPublished={page.isPublished}
          canEditSelected={page.canEditSelected}
          saving={page.saving}
          error={page.error}
          categories={page.categories}
          groups={page.groups}
          categoryLabelById={page.categoryLabelById}
          attachmentUrls={page.attachmentUrls}
          contentRef={page.contentRef}
          openNew={page.openNew}
          load={page.load}
          openArticle={page.openArticle}
          handleSave={page.handleSave}
          handleSubmitReview={page.handleSubmitReview}
          handleDecision={page.handleDecision}
          handleRecall={page.handleRecall}
          handleRetire={page.handleRetire}
          handleRepublish={page.handleRepublish}
          bases={page.bases}
          insertAtLineStart={page.insertAtLineStart}
          insertAroundSelection={page.insertAroundSelection}
          insertLink={page.insertLink}
          insertImage={page.insertImage}
          insertAttachment={page.insertAttachment}
        />
      </div>
    </>
  );
}
