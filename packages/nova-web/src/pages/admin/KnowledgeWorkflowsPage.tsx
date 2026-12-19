/* SPDX-License-Identifier: AGPL-3.0-only */
import { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'use-intl';
import { admin, knowledge, type AssignmentGroupItem, type CompanyItem, type KnowledgeApprovalWorkflow, type KnowledgeArticle, type KnowledgeBase, type KnowledgeCategory, type ServiceAdminItem } from '../../api/client';
import PageHeader from '../../components/PageHeader';
import Card from '../../components/Card';
import Spinner from '../../components/Spinner';
import { KnowledgeBasesAdmin, KnowledgeRunbooksAdmin } from './KnowledgeAdminExtras';

export default function KnowledgeWorkflowsPage() {
  const t = useTranslations('pages.admin.knowledgeWorkflows');
  const tActions = useTranslations('common.actions');
  const tFields = useTranslations('common.fields');
  const tStates = useTranslations('common.states');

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

  const [form, setForm] = useState({
    name: '',
    category_id: '',
    knowledge_base_id: '',
    is_active: true,
    sort_order: 100,
    steps: [{ assignment_group_id: '' }],
  });

  const [categoryForm, setCategoryForm] = useState({
    name: '',
    description: '',
    parent_id: '',
    knowledge_base_id: '',
    is_active: true,
  });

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
      knowledge.categories(),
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
    setCategoryForm({ name: '', description: '', parent_id: '', knowledge_base_id: bases[0]?.id || '', is_active: true });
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
    });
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

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
        <Card className="lg:col-span-1">
          <div className="flex items-center justify-between mb-3">
            <p className="text-sm font-semibold text-gray-900">{t('categoriesSection')}</p>
            <button onClick={startNewCategory} className="text-xs text-primary hover:text-primary/80">
              {t('newCategory')}
            </button>
          </div>
          <div className="space-y-2 max-h-[320px] overflow-y-auto pr-1">
            {categories.map((c) => (
              <div key={c.id} className={`p-2.5 rounded-sm border ${editingCategoryId === c.id ? 'border-primary/40 bg-primary/10' : 'border-gray-200'}`}>
                <button className="w-full text-left" onClick={() => startEditCategory(c.id)}>
                  <p className="text-sm font-medium text-gray-900">{categoryLabelById.get(c.id) || c.name}</p>
                  <p className="text-xs text-gray-500">{c.is_active ? tStates('active') : tStates('inactive')}</p>
                </button>
                <div className="mt-1.5 flex items-center gap-2">
                  <button onClick={() => startEditCategory(c.id)} className="text-xs text-primary hover:text-primary/80">{tActions('edit')}</button>
                  <button onClick={() => deleteCategory(c.id)} className="text-xs text-red-600 hover:text-red-800">{tActions('delete')}</button>
                </div>
              </div>
            ))}
            {categories.length === 0 && <p className="text-sm text-gray-400 py-6 text-center">{t('noCategories')}</p>}
          </div>
        </Card>

        <Card className="lg:col-span-2">
          {editingCategoryId ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">{tFields('name')}</label>
                  <input
                    value={categoryForm.name}
                    onChange={(e) => setCategoryForm((p) => ({ ...p, name: e.target.value }))}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">{t('knowledgeBase')}</label>
                  <select
                    value={categoryForm.knowledge_base_id}
                    onChange={(e) => setCategoryForm((p) => ({ ...p, knowledge_base_id: e.target.value }))}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white"
                  >
                    {bases.map((base) => <option key={base.id} value={base.id}>{base.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">{t('parentCategoryOptional')}</label>
                  <select
                    value={categoryForm.parent_id}
                    onChange={(e) => setCategoryForm((p) => ({ ...p, parent_id: e.target.value }))}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white"
                  >
                    <option value="">{t('topLevelCategory')}</option>
                    {categories
                      .filter((c) => c.id !== editingCategoryId)
                      .map((c) => (
                        <option key={c.id} value={c.id}>{categoryLabelById.get(c.id) || c.name}</option>
                      ))}
                  </select>
                </div>
                <div className="md:col-span-2">
                  <label className="block text-sm font-medium text-gray-700 mb-1">{tFields('description')}</label>
                  <textarea
                    rows={3}
                    value={categoryForm.description}
                    onChange={(e) => setCategoryForm((p) => ({ ...p, description: e.target.value }))}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">{tStates('active')}</label>
                  <label className="inline-flex items-center gap-2 text-sm text-gray-700">
                    <input
                      type="checkbox"
                      checked={categoryForm.is_active}
                      onChange={(e) => setCategoryForm((p) => ({ ...p, is_active: e.target.checked }))}
                    />
                    {tStates('enabled')}
                  </label>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <button
                  onClick={saveCategory}
                  disabled={savingCategory || !categoryForm.name.trim()}
                  className="px-4 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:bg-primary/90 disabled:opacity-50"
                >
                  {savingCategory ? tActions('saving') : editingCategoryId === 'new' ? t('createCategory') : t('saveCategory')}
                </button>
                <button
                  onClick={() => setEditingCategoryId(null)}
                  className="px-4 py-2 border border-gray-300 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-50"
                >
                  {tActions('cancel')}
                </button>
              </div>
            </div>
          ) : (
            <div className="text-sm text-gray-400 py-16 text-center">{t('selectCategoryHint')}</div>
          )}
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-1">
          <div className="space-y-2">
            {workflows.map((w) => (
              <div key={w.id} className={`p-3 rounded-lg border ${editingId === w.id ? 'border-primary/40 bg-primary/10' : 'border-gray-200'}`}>
                <button className="w-full text-left" onClick={() => setEditingId(w.id)}>
                  <p className="text-sm font-medium text-gray-900">{w.name}</p>
                  <p className="text-xs text-gray-500">{w.category_name || t('default')} • {t('stepsCount', { count: w.steps?.length || 0 })}</p>
                </button>
                <div className="mt-2 flex items-center gap-2">
                  <button onClick={() => setEditingId(w.id)} className="text-xs text-primary hover:text-primary/80">{tActions('edit')}</button>
                  <button onClick={() => remove(w.id)} className="text-xs text-red-600 hover:text-red-800">{tActions('delete')}</button>
                </div>
              </div>
            ))}
            {workflows.length === 0 && <p className="text-sm text-gray-400 py-8 text-center">{t('noWorkflows')}</p>}
          </div>
        </Card>

        <Card className="lg:col-span-2">
          {editingId ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">{tFields('name')}</label>
                  <input
                    value={form.name}
                    onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">{t('knowledgeBase')}</label>
                  <select
                    value={form.knowledge_base_id}
                    onChange={(e) => setForm((p) => ({ ...p, knowledge_base_id: e.target.value }))}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white"
                  >
                    <option value="">{t('allKnowledgeBases')}</option>
                    {bases.map((base) => <option key={base.id} value={base.id}>{base.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">{t('categoryOptional')}</label>
                  <select
                    value={form.category_id}
                    onChange={(e) => setForm((p) => ({ ...p, category_id: e.target.value }))}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white"
                  >
                    <option value="">{t('defaultAllCategories')}</option>
                    {categories.map((c) => <option key={c.id} value={c.id}>{categoryLabelById.get(c.id) || c.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">{t('sortOrder')}</label>
                  <input
                    type="number"
                    value={form.sort_order}
                    onChange={(e) => setForm((p) => ({ ...p, sort_order: parseInt(e.target.value) || 100 }))}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">{tStates('active')}</label>
                  <label className="inline-flex items-center gap-2 text-sm text-gray-700">
                    <input
                      type="checkbox"
                      checked={form.is_active}
                      onChange={(e) => setForm((p) => ({ ...p, is_active: e.target.checked }))}
                    />
                    {tStates('enabled')}
                  </label>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <p className="text-sm font-medium text-gray-800">{t('approvalSteps')}</p>
                  <button
                    onClick={() => setForm((p) => ({ ...p, steps: [...p.steps, { assignment_group_id: '' }] }))}
                    className="text-xs text-primary hover:text-primary/80"
                  >
                    {t('addStep')}
                  </button>
                </div>
                <div className="space-y-2">
                  {form.steps.map((s, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <span className="text-xs text-gray-500 w-12">{t('step', { number: idx + 1 })}</span>
                      <select
                        value={s.assignment_group_id}
                        onChange={(e) =>
                          setForm((p) => ({
                            ...p,
                            steps: p.steps.map((x, i) => (i === idx ? { assignment_group_id: e.target.value } : x)),
                          }))
                        }
                        className="flex-1 px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white"
                      >
                        <option value="">{t('selectGroup')}</option>
                        {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                      </select>
                      <button
                        onClick={() => setForm((p) => ({ ...p, steps: p.steps.filter((_, i) => i !== idx) }))}
                        className="text-xs text-red-600 hover:text-red-800"
                        disabled={form.steps.length <= 1}
                      >
                        {tActions('remove')}
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-3">
                <button
                  onClick={save}
                  disabled={saving || !form.name || form.steps.every((s) => !s.assignment_group_id)}
                  className="px-4 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:bg-primary/90 disabled:opacity-50"
                >
                  {saving ? tActions('saving') : editingId === 'new' ? t('createWorkflow') : t('saveChanges')}
                </button>
                <button
                  onClick={() => setEditingId(null)}
                  className="px-4 py-2 border border-gray-300 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-50"
                >
                  {tActions('cancel')}
                </button>
              </div>
            </div>
          ) : (
            <div className="text-sm text-gray-400 py-16 text-center">{t('selectWorkflowHint')}</div>
          )}
        </Card>
      </div>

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
