/* SPDX-License-Identifier: AGPL-3.0-only */
import { useTranslations } from 'use-intl';
import type { AssignmentGroupItem, KnowledgeApprovalWorkflow, KnowledgeBase, KnowledgeCategory } from '../../api/client';
import Card from '../../components/Card';

export type KnowledgeWorkflowForm = {
  name: string;
  category_id: string;
  knowledge_base_id: string;
  is_active: boolean;
  sort_order: number;
  steps: Array<{ assignment_group_id: string }>;
};

export function KnowledgeWorkflowAdmin({
  workflows,
  bases,
  categories,
  groups,
  categoryLabelById,
  editingId,
  form,
  setForm,
  saving,
  setEditingId,
  save,
  remove,
}: {
  workflows: KnowledgeApprovalWorkflow[];
  bases: KnowledgeBase[];
  categories: KnowledgeCategory[];
  groups: AssignmentGroupItem[];
  categoryLabelById: Map<string, string>;
  editingId: string | 'new' | null;
  form: KnowledgeWorkflowForm;
  setForm: (updater: (prev: KnowledgeWorkflowForm) => KnowledgeWorkflowForm) => void;
  saving: boolean;
  setEditingId: (id: string | 'new' | null) => void;
  save: () => void;
  remove: (id: string) => void;
}) {
  const t = useTranslations('pages.admin.knowledgeWorkflows');
  const tActions = useTranslations('common.actions');
  const tFields = useTranslations('common.fields');
  const tStates = useTranslations('common.states');

  return (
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
  );
}
