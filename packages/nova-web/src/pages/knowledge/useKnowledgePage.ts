/* SPDX-License-Identifier: AGPL-3.0-only */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import {
  knowledge,
  type AssignmentGroupItem,
  type KnowledgeArticle,
  type KnowledgeArticleDetail,
  type KnowledgeBase,
  type KnowledgeCategory,
  type KnowledgeFeedback,
  type KnowledgeGap,
  type KnowledgeUsage,
} from '../../api/client';
import { useUnsavedChangesGuard } from '../../hooks/useUnsavedChangesGuard';
import { useAttachmentObjectUrls } from '../../hooks/useAttachmentObjectUrls';
import { useKnowledgeEditorInsertHandlers } from './knowledgeEditorInsert';
import type { StatusFilter } from './knowledgeSections';

export const EMPTY_KNOWLEDGE_FORM = {
  title: '',
  content: '',
  category_id: '',
  assignment_group_id: '',
  owner_group_id: '',
  knowledge_base_id: '',
  valid_to: '',
  template_key: 'standard',
  is_featured: false,
  status: 'draft' as KnowledgeArticle['status'],
};

export function useKnowledgePage(
  t: (key: string) => string,
  canManageKnowledge: boolean,
) {
  const [searchParams, setSearchParams] = useSearchParams();

  const [articles, setArticles] = useState<KnowledgeArticle[]>([]);
  const [total, setTotal] = useState(0);
  const [directCategoryCounts, setDirectCategoryCounts] = useState<Record<string, number>>({});
  const [uncategorizedCount, setUncategorizedCount] = useState(0);
  const [categories, setCategories] = useState<KnowledgeCategory[]>([]);
  const [bases, setBases] = useState<KnowledgeBase[]>([]);
  const [groups, setGroups] = useState<AssignmentGroupItem[]>([]);
  const [gaps, setGaps] = useState<KnowledgeGap[]>([]);
  const [usage, setUsage] = useState<KnowledgeUsage | null>(null);
  const [feedbackQueue, setFeedbackQueue] = useState<KnowledgeFeedback[]>([]);
  const [selectedBaseId, setSelectedBaseId] = useState('all');
  const [sort, setSort] = useState('updated');
  const [offset, setOffset] = useState(0);
  const pageSize = 50;
  const canAuthor = canManageKnowledge || bases.some((base) => base.can_contribute);
  const isReadOnlyView = !canAuthor;
  const [selectedId, setSelectedId] = useState<string | 'new' | null>(null);
  const [selected, setSelected] = useState<KnowledgeArticleDetail | null>(null);
  const [form, setForm] = useState(EMPTY_KNOWLEDGE_FORM);
  const [baseline, setBaseline] = useState(EMPTY_KNOWLEDGE_FORM);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const contentRef = useRef<HTMLTextAreaElement | null>(null);
  const attachmentUrls = useAttachmentObjectUrls(form.content);
  const [switchDialogOpen, setSwitchDialogOpen] = useState(false);
  const pendingArticleAction = useRef<(() => void) | null>(null);

  const isArticleDirty = useMemo(
    () => !isReadOnlyView && selectedId !== null && JSON.stringify(form) !== JSON.stringify(baseline),
    [baseline, form, isReadOnlyView, selectedId],
  );

  const saveRef = useRef<() => Promise<boolean>>(async () => false);

  const {
    dialogOpen: unsavedDialogOpen,
    saving: unsavedDialogSaving,
    stayOnPage,
    leaveWithoutSaving,
    saveAndLeave,
  } = useUnsavedChangesGuard({
    isDirty: isArticleDirty,
    enabled: !isReadOnlyView,
    onSave: useCallback(() => saveRef.current(), []),
  });

  const requestArticleSwitch = useCallback((action: () => void) => {
    if (!isArticleDirty) {
      action();
      return;
    }
    pendingArticleAction.current = action;
    setSwitchDialogOpen(true);
  }, [isArticleDirty]);

  const completeArticleSwitch = useCallback(() => {
    const action = pendingArticleAction.current;
    pendingArticleAction.current = null;
    setSwitchDialogOpen(false);
    action?.();
  }, []);

  const stayOnArticle = useCallback(() => {
    pendingArticleAction.current = null;
    setSwitchDialogOpen(false);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params: Record<string, string> = { limit: String(pageSize), offset: String(offset), sort };
      if (search.trim()) params.search = search.trim();
      if (selectedCategoryId === 'uncategorized') params.uncategorized = 'true';
      else if (selectedCategoryId !== 'all') params.category_id = selectedCategoryId;
      if (selectedBaseId !== 'all') params.knowledge_base_id = selectedBaseId;
      if (!isReadOnlyView && statusFilter !== 'all') params.status = statusFilter;
      if (isReadOnlyView) params.only_published = 'true';
      const [aRes, cRes, bRes] = await Promise.all([
        knowledge.articles(params),
        knowledge.categories(selectedBaseId !== 'all' ? { knowledge_base_id: selectedBaseId } : {}),
        knowledge.bases(),
      ]);
      const canEditAny = canManageKnowledge || bRes.bases.some((base) => base.can_contribute);
      const gRes = canEditAny
        ? await knowledge.assignmentGroups()
        : { assignment_groups: [] as AssignmentGroupItem[] };
      setArticles(aRes.articles);
      setTotal(aRes.total ?? aRes.articles.length);
      setDirectCategoryCounts(aRes.category_counts || {});
      setUncategorizedCount(aRes.uncategorized_count ?? 0);
      setCategories(cRes.categories.filter((c) => c.is_active));
      setBases(bRes.bases);
      setGroups(gRes.assignment_groups.filter((g) => g.is_active));
      if (canManageKnowledge) {
        const [gapRes, usageRes, feedbackRes] = await Promise.all([
          knowledge.gaps(),
          knowledge.usage(),
          knowledge.feedbackQueue(),
        ]);
        setGaps(gapRes.gaps.filter((g) => g.status !== 'closed'));
        setUsage(usageRes);
        setFeedbackQueue(feedbackRes.feedback);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [canManageKnowledge, isReadOnlyView, offset, search, selectedBaseId, selectedCategoryId, sort, statusFilter, t]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, search ? 250 : 0);
    return () => window.clearTimeout(timer);
  }, [load, search]);

  const filtered = articles;

  const categoryLabelById = useMemo(() => {
    const byId = new Map(categories.map((c) => [c.id, c]));
    const cache = new Map<string, string>();
    const labelFor = (id: string): string => {
      if (cache.has(id)) return cache.get(id)!;
      const current = byId.get(id);
      if (!current) return id;
      const label = current.parent_id && byId.has(current.parent_id)
        ? `${labelFor(current.parent_id)} / ${current.name}`
        : current.name;
      cache.set(id, label);
      return label;
    };
    const map = new Map<string, string>();
    categories.forEach((c) => map.set(c.id, labelFor(c.id)));
    return map;
  }, [categories]);

  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    let uncategorized = 0;
    const children = new Map<string, string[]>();
    for (const category of categories) {
      if (!category.parent_id) continue;
      const list = children.get(category.parent_id) || [];
      list.push(category.id);
      children.set(category.parent_id, list);
    }
    const descendants = (id: string): string[] => [id, ...(children.get(id) || []).flatMap(descendants)];
    uncategorized = uncategorizedCount;
    for (const category of categories) {
      const ids = descendants(category.id);
      counts.set(category.id, ids.reduce((sum, id) => sum + (directCategoryCounts[id] || 0), 0));
    }
    return { counts, uncategorized };
  }, [categories, directCategoryCounts, uncategorizedCount]);

  const openNew = () => {
    if (isReadOnlyView) return;
    requestArticleSwitch(() => {
      setSearchParams({}, { replace: true });
      setSelectedId('new');
      setSelected(null);
      const next = { ...EMPTY_KNOWLEDGE_FORM, knowledge_base_id: selectedBaseId !== 'all' ? selectedBaseId : (bases.find((base) => base.name === 'Knowledge')?.id || bases[0]?.id || '') };
      setForm(next);
      setBaseline(next);
      setError('');
    });
  };

  const openSeq = useRef(0);
  const openArticle = useCallback(async (id: string) => {
    requestArticleSwitch(async () => {
      const seq = ++openSeq.current;
      setError('');
      setSearchParams({ articleId: id }, { replace: true });
      setSelectedId(id);
      try {
        const detail = await knowledge.article(id);
        if (seq !== openSeq.current) return;
        setSelected(detail);
        const nextForm = {
          title: detail.title,
          content: detail.content,
          category_id: detail.category_id || '',
          assignment_group_id: detail.assignment_group_id || '',
          owner_group_id: detail.owner_group_id || '',
          knowledge_base_id: detail.knowledge_base_id || '',
          valid_to: detail.valid_to ? String(detail.valid_to).slice(0, 10) : '',
          template_key: detail.template_key || 'standard',
          is_featured: Boolean(detail.is_featured),
          status: detail.status,
        };
        setForm(nextForm);
        setBaseline(nextForm);
      } catch (err: unknown) {
        if (seq !== openSeq.current) return;
        setSelected(null);
        setError(err instanceof Error ? err.message : t('loadArticleFailed'));
      }
    });
  }, [requestArticleSwitch, setSearchParams, t]);

  const articleIdParam = searchParams.get('articleId');
  const openedArticleParam = useRef<string | null>(null);
  useEffect(() => {
    if (!articleIdParam) {
      openedArticleParam.current = null;
      if (selectedId && selectedId !== 'new') {
        openSeq.current += 1;
        setSelectedId(null);
        setSelected(null);
        setForm(EMPTY_KNOWLEDGE_FORM);
        setBaseline(EMPTY_KNOWLEDGE_FORM);
        setError('');
      }
      return;
    }
    if (loading) return;
    if (openedArticleParam.current === articleIdParam) return;
    openedArticleParam.current = articleIdParam;
    const timer = window.setTimeout(() => { void openArticle(articleIdParam); }, 0);
    return () => window.clearTimeout(timer);
  }, [articleIdParam, loading, openArticle, selectedId]);

  const handleSave = useCallback(async (): Promise<boolean> => {
    setSaving(true);
    setError('');
    try {
      if (selectedId === 'new' || !selectedId) {
        const created = await knowledge.createArticle({
          title: form.title,
          content: form.content,
          category_id: form.category_id || null,
          assignment_group_id: form.assignment_group_id || null,
          owner_group_id: form.owner_group_id || null,
          knowledge_base_id: form.knowledge_base_id || null,
          valid_to: form.valid_to || null,
          template_key: form.template_key,
          is_featured: form.is_featured,
        });
        await load();
        setSearchParams({ articleId: created.id }, { replace: true });
        setSelectedId(created.id);
        const detail = await knowledge.article(created.id);
        setSelected(detail);
        const nextForm = {
          title: detail.title,
          content: detail.content,
          category_id: detail.category_id || '',
          assignment_group_id: detail.assignment_group_id || '',
          owner_group_id: detail.owner_group_id || '',
          knowledge_base_id: detail.knowledge_base_id || '',
          valid_to: detail.valid_to ? String(detail.valid_to).slice(0, 10) : '',
          template_key: detail.template_key || 'standard',
          is_featured: Boolean(detail.is_featured),
          status: detail.status,
        };
        setForm(nextForm);
        setBaseline(nextForm);
      } else if (selected?.status === 'published') {
        await knowledge.updateArticle(selectedId, {
          valid_to: form.valid_to || null,
          is_featured: form.is_featured,
        });
        await load();
        setBaseline(form);
      } else {
        await knowledge.updateArticle(selectedId, {
          title: form.title,
          content: form.content,
          category_id: form.category_id || null,
          assignment_group_id: form.assignment_group_id || null,
          owner_group_id: form.owner_group_id || null,
          knowledge_base_id: form.knowledge_base_id || null,
          valid_to: form.valid_to || null,
          is_featured: form.is_featured,
        });
        await load();
        setBaseline(form);
      }
      return true;
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('saveFailed'));
      return false;
    } finally {
      setSaving(false);
    }
  }, [form, load, selected, selectedId, t]);

  useEffect(() => {
    saveRef.current = handleSave;
  });

  const handleSubmitReview = async () => {
    if (!selected || !selectedId || selectedId === 'new') return;
    setSaving(true);
    setError('');
    try {
      await knowledge.submitForReview(selectedId);
      await load();
      await openArticle(selectedId);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('submitReviewFailed'));
    } finally {
      setSaving(false);
    }
  };

  const handleDecision = async (approvalId: string, decision: 'approved' | 'rejected') => {
    if (!selectedId || selectedId === 'new') return;
    setSaving(true);
    setError('');
    try {
      await knowledge.decideApproval(selectedId, approvalId, decision);
      await openArticle(selectedId);
      await load();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('decideFailed'));
    } finally {
      setSaving(false);
    }
  };

  const isPublished = selected?.status === 'published';
  const canEditSelected = !isReadOnlyView || Boolean(selected?.can_contribute);

  const runLifecycle = async (action: () => Promise<unknown>) => {
    if (!selectedId || selectedId === 'new') return;
    setSaving(true);
    setError('');
    try {
      await action();
      await load();
      await openArticle(selectedId);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const {
    insertAtLineStart,
    insertAroundSelection,
    insertLink,
    insertImage,
    insertAttachment,
  } = useKnowledgeEditorInsertHandlers(contentRef, form.content, setForm, selectedId, setError, t);

  return {
    isReadOnlyView,
    loading,
    articles,
    total,
    categories,
    bases,
    groups,
    gaps,
    usage,
    selectedBaseId,
    setSelectedBaseId: (id: string) => { setSelectedBaseId(id); setOffset(0); },
    sort,
    setSort: (value: string) => { setSort(value); setOffset(0); },
    offset,
    setOffset,
    pageSize,
    feedbackQueue,
    canEditSelected,
    selectedId,
    selected,
    form,
    setForm,
    saving,
    statusFilter,
    setStatusFilter: (value: StatusFilter) => { setStatusFilter(value); setOffset(0); },
    selectedCategoryId,
    setSelectedCategoryId: (id: string) => { setSelectedCategoryId(id); setOffset(0); },
    search,
    setSearch: (value: string) => { setSearch(value); setOffset(0); },
    error,
    contentRef,
    attachmentUrls,
    unsavedDialogOpen,
    unsavedDialogSaving,
    switchDialogOpen,
    stayOnPage,
    leaveWithoutSaving,
    saveAndLeave,
    stayOnArticle,
    completeArticleSwitch,
    handleSave,
    filtered,
    categoryLabelById,
    categoryCounts,
    openNew,
    openArticle,
    load,
    handleSubmitReview,
    handleDecision,
    handleRecall: () => runLifecycle(() => knowledge.recall(String(selectedId))),
    handleRetire: () => runLifecycle(() => knowledge.retire(String(selectedId))),
    handleRepublish: () => runLifecycle(() => knowledge.republish(String(selectedId))),
    isPublished,
    insertAtLineStart,
    insertAroundSelection,
    insertLink,
    insertImage,
    insertAttachment,
  };
}
