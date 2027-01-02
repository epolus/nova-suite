/* SPDX-License-Identifier: AGPL-3.0-only */
import { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'use-intl';
import { admin, knowledge, type AssignmentGroupItem, type CompanyItem, type KnowledgeApprovalWorkflow, type KnowledgeArticle, type KnowledgeBase, type KnowledgeCategory, type ServiceAdminItem } from '../../api/client';
import PageHeader from '../../components/PageHeader';
import Spinner from '../../components/Spinner';
import { KnowledgeBasesAdmin, KnowledgeRunbooksAdmin } from './KnowledgeAdminExtras';
import { KnowledgeCategoryAdmin, type KnowledgeCategoryForm } from './KnowledgeCategoryAdmin';
import { KnowledgeWorkflowAdmin, type KnowledgeWorkflowForm } from './KnowledgeWorkflowAdmin';
import { knowledgeCategoryLabels } from '../knowledge/knowledgeCategoryTree';
import type { CatalogEditorLocale } from './catalogEditorLocale';

export default function KnowledgeWorkflowsPage() {
  const t = useTranslations('pages.admin.knowledgeWorkflows');

  const [workflows, setWorkflows] = useState<KnowledgeApprovalWorkflow[]>([]);
  const [categories, setCategories] = useState<KnowledgeCategory[]>([]);
  const [bases, setBases] = useState<KnowledgeBase[]>([]);
  const [companies, setCompanies] = useState<CompanyItem[]>([]);
  const [services, setServices] = useState<ServiceAdminItem[]>([]);
  const [articles, setArticles] = useState<KnowledgeArticle[]>([]);
  const [runbooks, setRunbooks] = useState<Array<Record<string, unknown>>>([]);
  const [groups, setGroups] = useState<AssignmentGroupItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<string | 'new' | null>(null);
  const [editingCategoryId, setEditingCategoryId] = useState<string | 'new' | null>(null);
  const [editingBaseId, setEditingBaseId] = useState<string | 'new' | null>(null);
  const [saving, setSaving] = useState(false);
  const [savingCategory, setSavingCategory] = useState(false);
  const [savingBase, setSavingBase] = useState(false);
  const [runbookForm, setRunbookForm] = useState({ service_id: '', kb_article_id: '' });

  const [form, setForm] = useState<KnowledgeWorkflowForm>({
    name: '',
    category_id: '',
    knowledge_base_id: '',
    is_active: true,
    sort_order: 100,
    steps: [{ assignment_group_id: '' }],
  });

  const [categoryForm, setCategoryForm] = useState<KnowledgeCategoryForm>({
    name: '',
    description: '',
    parent_id: '',
    knowledge_base_id: '',
    is_active: true,
    translations: [],
  });
  const [categoryLocale, setCategoryLocale] = useState<CatalogEditorLocale>('en');

  const [baseForm, setBaseForm] = useState({
    name: '',
    description: '',
    audience_company_id: '',
    read_group_id: '',
    contribute_group_id: '',
    is_active: true,
  });

  const fetchAll = () => {
    Promise.all([
      knowledge.workflows(),
      knowledge.categories({ include_translations: 'true' }),
      knowledge.bases(),
      knowledge.articles({ status: 'published', limit: '100' }),
      knowledge.runbooks(),
      admin.assignmentGroups(),
      admin.companies(),
      admin.services(),
    ]).then(([w, c, b, a, r, g, co, s]) => {
      setWorkflows(w.workflows);
      setCategories(c.categories);
      setBases(b.bases);
      setArticles(a.articles);
      setRunbooks(r.runbooks);
      setGroups(g.assignment_groups.filter((x) => x.is_active));
      setCompanies(co.companies.filter((x) => x.is_active));
      setServices(s.services.filter((x) => x.is_active));
      setLoading(false);
    });
  };

  const load = () => {
    setLoading(true);
    fetchAll();
  };

  const categoryLabelById = useMemo(() => knowledgeCategoryLabels(categories), [categories]);

  useEffect(() => {
    fetchAll();
  }, []);

  const selected = useMemo(
    () => (editingId && editingId !== 'new' ? workflows.find((w) => w.id === editingId) || null : null),
    [editingId, workflows],
  );

  const formKey = editingId === 'new' ? 'new' : (selected?.id ?? null);
  const [prevFormKey, setPrevFormKey] = useState<string | null | undefined>(undefined);
  if (formKey !== prevFormKey) {
    setPrevFormKey(formKey);
    if (editingId === 'new') {
      setForm({ name: '', category_id: '', knowledge_base_id: '', is_active: true, sort_order: 100, steps: [{ assignment_group_id: '' }] });
    } else if (selected) {
      setForm({
        name: selected.name,
        category_id: selected.category_id || '',
        knowledge_base_id: selected.knowledge_base_id || '',
        is_active: selected.is_active,
        sort_order: selected.sort_order,
        steps: selected.steps?.length ? selected.steps.map((s) => ({ assignment_group_id: s.assignment_group_id })) : [{ assignment_group_id: '' }],
      });
    }
  }

  const save = async () => {
    setSaving(true);
    const payload = {
      name: form.name,
      category_id: form.category_id || null,
      knowledge_base_id: form.knowledge_base_id || null,
      is_active: form.is_active,
      sort_order: form.sort_order,
      steps: form.steps
        .filter((s) => s.assignment_group_id)
        .map((s, idx) => ({ step_order: idx + 1, assignment_group_id: s.assignment_group_id })),
    };
    try {
      if (editingId === 'new') await knowledge.createWorkflow(payload);
      else if (editingId) await knowledge.updateWorkflow(editingId, payload);
      setEditingId(null);
      load();
    } finally {
      setSaving(false);
    }
  };

  const remove = async (id: string) => {
    if (!confirm(t('confirmDeleteWorkflow'))) return;
    await knowledge.deleteWorkflow(id);
    load();
  };

  const startNewCategory = () => {
    setEditingCategoryId('new');
    setCategoryForm({ name: '', description: '', parent_id: '', knowledge_base_id: bases[0]?.id || '', is_active: true, translations: [] });
    setCategoryLocale('en');
  };

  const startEditCategory = (id: string) => {
    const c = categories.find((x) => x.id === id);
    if (!c) return;
    setEditingCategoryId(id);
    setCategoryForm({
      name: c.name,
      description: c.description || '',
      parent_id: c.parent_id || '',
      knowledge_base_id: c.knowledge_base_id || '',
      is_active: c.is_active,
      translations: c.translations || [],
    });
    setCategoryLocale('en');
  };

  const saveCategory = async () => {
    if (!categoryForm.name.trim()) return;
    setSavingCategory(true);
    try {
      const payload = {
        name: categoryForm.name.trim(),
        description: categoryForm.description.trim() || null,
        parent_id: categoryForm.parent_id || null,
        knowledge_base_id: categoryForm.knowledge_base_id || null,
        is_active: categoryForm.is_active,
        translations: categoryForm.translations.filter((row) => (row.name || '').trim() || (row.description || '').trim()),
      };
      if (editingCategoryId === 'new') await knowledge.createCategory(payload);
      else if (editingCategoryId) await knowledge.updateCategory(editingCategoryId, payload);
      setEditingCategoryId(null);
      load();
    } finally {
      setSavingCategory(false);
    }
  };

  const deleteCategory = async (id: string) => {
    if (!confirm(t('confirmDeleteCategory'))) return;
    await knowledge.deleteCategory(id);
    if (editingCategoryId === id) setEditingCategoryId(null);
    load();
  };

  const startNewBase = () => {
    setEditingBaseId('new');
    setBaseForm({ name: '', description: '', audience_company_id: '', read_group_id: '', contribute_group_id: '', is_active: true });
  };

  const startEditBase = (id: string) => {
    const base = bases.find((item) => item.id === id);
    if (!base) return;
    setEditingBaseId(id);
    setBaseForm({
      name: base.name,
      description: base.description || '',
      audience_company_id: base.audience_company_id || '',
      read_group_id: base.read_group_id || '',
      contribute_group_id: base.contribute_group_id || '',
      is_active: base.is_active,
    });
  };

  const saveBase = async () => {
    if (!baseForm.name.trim()) return;
    setSavingBase(true);
    try {
      const payload = {
        name: baseForm.name.trim(),
        description: baseForm.description.trim() || null,
        audience_company_id: baseForm.audience_company_id || null,
        read_group_id: baseForm.read_group_id || null,
        contribute_group_id: baseForm.contribute_group_id || null,
        is_active: baseForm.is_active,
      };
      if (editingBaseId === 'new') await knowledge.createBase(payload);
      else if (editingBaseId) await knowledge.updateBase(editingBaseId, payload);
      setEditingBaseId(null);
      load();
    } finally {
      setSavingBase(false);
    }
  };

  const saveRunbook = async () => {
    if (!runbookForm.service_id || !runbookForm.kb_article_id) return;
    await knowledge.saveRunbook(runbookForm);
    setRunbookForm({ service_id: '', kb_article_id: '' });
    load();
  };

  if (loading) return <Spinner />;

  return (
    <>
      <PageHeader
        title={t('title')}
        description={t('description')}
        action={
          <button
            onClick={() => setEditingId('new')}
            className="px-4 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:bg-primary/90"
          >
            {t('newWorkflow')}
          </button>
        }
      />

      <KnowledgeBasesAdmin
        bases={bases}
        companies={companies}
        groups={groups}
        editingBaseId={editingBaseId}
        baseForm={baseForm}
        setBaseForm={setBaseForm}
        savingBase={savingBase}
        startNewBase={startNewBase}
        startEditBase={startEditBase}
        saveBase={saveBase}
        cancelBase={() => setEditingBaseId(null)}
      />

      <KnowledgeCategoryAdmin
        categories={categories}
        bases={bases}
        categoryLabelById={categoryLabelById}
        editingCategoryId={editingCategoryId}
        categoryForm={categoryForm}
        setCategoryForm={setCategoryForm}
        savingCategory={savingCategory}
        startNewCategory={startNewCategory}
        startEditCategory={startEditCategory}
        saveCategory={saveCategory}
        deleteCategory={deleteCategory}
        cancelCategory={() => setEditingCategoryId(null)}
        activeLocale={categoryLocale}
        setActiveLocale={setCategoryLocale}
      />

      <KnowledgeWorkflowAdmin
        workflows={workflows}
        bases={bases}
        categories={categories}
        groups={groups}
        categoryLabelById={categoryLabelById}
        editingId={editingId}
        form={form}
        setForm={setForm}
        saving={saving}
        setEditingId={setEditingId}
        save={save}
        remove={remove}
      />

      <KnowledgeRunbooksAdmin
        services={services}
        articles={articles}
        runbooks={runbooks}
        runbookForm={runbookForm}
        setRunbookForm={setRunbookForm}
        saveRunbook={saveRunbook}
        deleteRunbook={(id) => { void knowledge.deleteRunbook(id).then(load); }}
      />
    </>
  );
}
