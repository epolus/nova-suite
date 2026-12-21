/* SPDX-License-Identifier: AGPL-3.0-only */
import type { Dispatch, Ref, SetStateAction } from 'react';
import { useTranslations } from 'use-intl';
import {
  knowledge,
  type AssignmentGroupItem,
  type KnowledgeArticleDetail,
  type KnowledgeBase,
  type KnowledgeCategory,
} from '../../api/client';
import Card from '../../components/Card';
import Badge from '../../components/Badge';
import Spinner from '../../components/Spinner';
import { Button } from '../../components/ui/button';
import {
  ArticleContentSection,
  ArticleDetailsSection,
  ArticleEditorEmpty,
  ArticleEditorNotFound,
  ArticleMetaFooter,
} from './articleEditorParts';
import { FeedbackBlock } from './FeedbackBlock';
import type { KnowledgeForm } from './knowledgeSections';

export function ArticleEditorPanel({
  selectedId,
  selected,
  articleLoading,
  onClearSelection,
  form,
  setForm,
  isReadOnlyView,
  isPublished,
  canEditSelected,
  saving,
  error,
  categories,
  groups,
  categoryLabelById,
  attachmentUrls,
  contentRef,
  openNew,
  load,
  openArticle,
  handleSave,
  handleSubmitReview,
  handleDecision,
  handleRecall,
  handleRetire,
  handleRepublish,
  bases,
  insertAtLineStart,
  insertAroundSelection,
  insertLink,
  insertImage,
  insertAttachment,
}: {
  selectedId: string | 'new' | null;
  selected: KnowledgeArticleDetail | null;
  articleLoading: boolean;
  onClearSelection: () => void;
  form: KnowledgeForm;
  setForm: Dispatch<SetStateAction<KnowledgeForm>>;
  isReadOnlyView: boolean;
  isPublished: boolean;
  canEditSelected: boolean;
  saving: boolean;
  error: string;
  categories: KnowledgeCategory[];
  groups: AssignmentGroupItem[];
  categoryLabelById: Map<string, string>;
  attachmentUrls: Record<string, string>;
  contentRef: Ref<HTMLTextAreaElement>;
  openNew: () => void;
  load: () => Promise<void>;
  openArticle: (id: string) => Promise<void>;
  handleSave: () => void;
  handleSubmitReview: () => void;
  handleDecision: (approvalId: string, decision: 'approved' | 'rejected') => void;
  handleRecall: () => void;
  handleRetire: () => void;
  handleRepublish: () => void;
  bases: KnowledgeBase[];
  insertAtLineStart: (prefix: string) => void;
  insertAroundSelection: (before: string, after?: string) => void;
  insertLink: () => void;
  insertImage: () => void;
  insertAttachment: () => void;
}) {
  const t = useTranslations('pages.knowledge');
  const tActions = useTranslations('common.actions');
  const locked = selectedId !== 'new' && selected?.status !== 'draft';
  const currentStep = selected?.approvals?.filter((ap) => ap.status === 'pending').sort((a, b) => a.step_order - b.step_order)[0]?.step_order;

  if (!selectedId) {
    return <ArticleEditorEmpty isReadOnlyView={isReadOnlyView} openNew={openNew} />;
  }

  if (selectedId !== 'new' && !selected) {
    if (articleLoading) {
      return (
        <div className="lg:col-span-3">
          <Card>
            <Spinner />
          </Card>
        </div>
      );
    }
    return <ArticleEditorNotFound onBack={onClearSelection} />;
  }

  return (
    <div className="lg:col-span-3">
      <Card>
        <div className="space-y-6">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              {selected ? (
                <div className="flex items-center gap-2 mb-0.5">
                  <span className="text-xs font-mono text-gray-400">{selected.number}</span>
                  <Badge value={selected.status} />
                  {selected.version_no && (
                    <span className="text-xs text-gray-400">v{selected.version_no}</span>
                  )}
                </div>
              ) : (
                <p className="text-xs text-gray-400 mb-0.5">{t('newArticle')}</p>
              )}
              <h2 className="text-lg font-semibold text-gray-900 truncate">
                {form.title || t('untitled')}
              </h2>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {canEditSelected && selectedId !== 'new' && (isPublished || selected?.status === 'outdated') && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={async () => {
                    if (!selectedId || selectedId === 'new') return;
                    const created = await knowledge.newVersion(selectedId);
                    await load();
                    await openArticle(created.id);
                  }}
                >
                  {t('newVersion')}
                </Button>
              )}
              {canEditSelected && selectedId !== 'new' && selected?.status === 'draft' && (
                <Button variant="outline" size="sm" onClick={handleSubmitReview} disabled={saving}>
                  {t('submitForReview')}
                </Button>
              )}
              {canEditSelected && selected?.status === 'review' && (
                <Button variant="outline" size="sm" onClick={handleRecall} disabled={saving}>{t('recall')}</Button>
              )}
              {canEditSelected && isPublished && (
                <Button variant="outline" size="sm" onClick={handleRetire} disabled={saving}>{t('retire')}</Button>
              )}
              {canEditSelected && selected?.status === 'retired' && (
                <Button variant="outline" size="sm" onClick={handleRepublish} disabled={saving}>{t('republish')}</Button>
              )}
              {canEditSelected && (
                <Button
                  size="sm"
                  onClick={handleSave}
                  disabled={saving || (selectedId !== 'new' && selected?.status !== 'draft' && selected?.status !== 'published') || !form.title || !form.content}
                >
                  {saving ? tActions('saving') : selectedId === 'new' ? tActions('create') : selected?.status !== 'draft' && selected?.status !== 'published' ? t('readOnly') : tActions('save')}
                </Button>
              )}
            </div>
          </div>

          {error && (
            <div className="px-3 py-2.5 text-sm rounded-lg border border-red-200 bg-red-50 text-red-700">
              {error}
            </div>
          )}

          <ArticleDetailsSection
            selectedId={selectedId}
            form={form}
            setForm={setForm}
            locked={locked}
            isPublished={isPublished}
            isReadOnlyView={isReadOnlyView}
            canEditSelected={canEditSelected}
            categories={categories}
            groups={groups}
            categoryLabelById={categoryLabelById}
            bases={bases}
          />

          <ArticleContentSection
            selected={selected}
            form={form}
            setForm={setForm}
            locked={locked}
            isPublished={isPublished}
            isReadOnlyView={isReadOnlyView}
            attachmentUrls={attachmentUrls}
            contentRef={contentRef}
            insertAtLineStart={insertAtLineStart}
            insertAroundSelection={insertAroundSelection}
            insertLink={insertLink}
            insertImage={insertImage}
            insertAttachment={insertAttachment}
          />

          {selected?.versions?.length ? (
            <div>
              <h3 className="font-semibold text-gray-900 mb-3">{t('versions')}</h3>
              <div className="flex flex-wrap gap-2">
                {selected.versions.map((v) => (
                  <button
                    key={v.id}
                    onClick={() => openArticle(v.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                      v.id === selected.id
                        ? 'bg-primary/10 border-primary/30 text-primary'
                        : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
                    }`}
                  >
                    {v.number} · v{v.version_no} · <Badge value={v.status} />
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {selected?.approvals?.length ? (
            <div>
              <h3 className="font-semibold text-gray-900 mb-3">{t('approvalSteps')}</h3>
              <div className="space-y-2">
                {selected.approvals.map((ap) => (
                  <div key={ap.id} className="flex items-center gap-3 px-4 py-3 rounded-lg border border-gray-200 bg-gray-50/40">
                    <span className="text-xs text-gray-400">{t('step', { order: ap.step_order })}</span>
                    <span className="text-sm font-medium text-gray-800">{ap.assignment_group_name}</span>
                    <Badge value={ap.status} />
                    {ap.notes && <span className="text-xs text-gray-500">{ap.notes}</span>}
                    {ap.decided_by_name && <span className="text-xs text-gray-400">{ap.decided_by_name}</span>}
                    {ap.status === 'pending' && ap.step_order === currentStep && (
                      <div className="ml-auto flex items-center gap-2">
                        <Button size="sm" onClick={() => handleDecision(ap.id, 'approved')} className="bg-green-600 hover:bg-green-700">
                          {tActions('approve')}
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => handleDecision(ap.id, 'rejected')} className="text-red-600 border-red-200 hover:bg-red-50">
                          {tActions('reject')}
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {selected && <ArticleMetaFooter selected={selected} />}

          {selected && (isPublished || selected.feedback?.length) ? (
            <FeedbackBlock articleId={selected.id} feedback={selected.feedback || []} onChanged={() => openArticle(selected.id)} canResolve={canEditSelected} />
          ) : null}
        </div>
      </Card>
    </div>
  );
}
