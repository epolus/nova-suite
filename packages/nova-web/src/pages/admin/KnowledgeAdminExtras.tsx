/* SPDX-License-Identifier: AGPL-3.0-only */
import { useTranslations } from 'use-intl';
import type { AssignmentGroupItem, CompanyItem, KnowledgeArticle, KnowledgeBase, ServiceAdminItem } from '../../api/client';
import Card from '../../components/Card';

export type KnowledgeBaseForm = {
  name: string;
  description: string;
  audience_company_id: string;
  read_group_id: string;
  contribute_group_id: string;
  is_active: boolean;
};

export function KnowledgeBasesAdmin({
  bases,
  companies,
  groups,
  editingBaseId,
  baseForm,
  setBaseForm,
  savingBase,
  startNewBase,
  startEditBase,
  saveBase,
  cancelBase,
}: {
  bases: KnowledgeBase[];
  companies: CompanyItem[];
  groups: AssignmentGroupItem[];
  editingBaseId: string | 'new' | null;
  baseForm: KnowledgeBaseForm;
  setBaseForm: (updater: (prev: KnowledgeBaseForm) => KnowledgeBaseForm) => void;
  savingBase: boolean;
  startNewBase: () => void;
  startEditBase: (id: string) => void;
  saveBase: () => void;
  cancelBase: () => void;
}) {
  const t = useTranslations('pages.admin.knowledgeWorkflows');
  const tActions = useTranslations('common.actions');
  const tFields = useTranslations('common.fields');
  const tStates = useTranslations('common.states');

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
      <Card className="lg:col-span-1">
        <div className="flex items-center justify-between mb-3">
          <p className="text-sm font-semibold text-gray-900">{t('basesSection')}</p>
          <button onClick={startNewBase} className="text-xs text-primary hover:text-primary/80">{t('newBase')}</button>
        </div>
        <div className="space-y-2 max-h-[320px] overflow-y-auto pr-1">
          {bases.map((base) => (
            <button key={base.id} className={`w-full text-left p-2.5 rounded-sm border ${editingBaseId === base.id ? 'border-primary/40 bg-primary/10' : 'border-gray-200'}`} onClick={() => startEditBase(base.id)}>
              <p className="text-sm font-medium text-gray-900">{base.name}</p>
              <p className="text-xs text-gray-500">{base.audience_company_name || t('allCompanies')} · {base.is_active ? tStates('active') : tStates('inactive')}</p>
            </button>
          ))}
          {bases.length === 0 && <p className="text-sm text-gray-400 py-6 text-center">{t('noBases')}</p>}
        </div>
      </Card>
      <Card className="lg:col-span-2">
        {editingBaseId ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">{tFields('name')}</label>
              <input value={baseForm.name} onChange={(e) => setBaseForm((p) => ({ ...p, name: e.target.value }))} className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm" />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">{t('audienceCompany')}</label>
              <select value={baseForm.audience_company_id} onChange={(e) => setBaseForm((p) => ({ ...p, audience_company_id: e.target.value }))} className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white">
                <option value="">{t('allCompanies')}</option>
                {companies.map((company) => <option key={company.id} value={company.id}>{company.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">{t('readGroup')}</label>
              <select value={baseForm.read_group_id} onChange={(e) => setBaseForm((p) => ({ ...p, read_group_id: e.target.value }))} className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white">
                <option value="">{t('none')}</option>
                {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">{t('contributeGroup')}</label>
              <select value={baseForm.contribute_group_id} onChange={(e) => setBaseForm((p) => ({ ...p, contribute_group_id: e.target.value }))} className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white">
                <option value="">{t('none')}</option>
                {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
            </div>
            <div className="md:col-span-2">
              <label className="block text-sm font-medium text-gray-700 mb-1">{tFields('description')}</label>
              <textarea rows={2} value={baseForm.description} onChange={(e) => setBaseForm((p) => ({ ...p, description: e.target.value }))} className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm" />
            </div>
            <label className="inline-flex items-center gap-2 text-sm text-gray-700">
              <input type="checkbox" checked={baseForm.is_active} onChange={(e) => setBaseForm((p) => ({ ...p, is_active: e.target.checked }))} />
              {tStates('enabled')}
            </label>
            <div className="md:col-span-2 flex items-center gap-3">
              <button onClick={saveBase} disabled={savingBase || !baseForm.name.trim()} className="px-4 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:bg-primary/90 disabled:opacity-50">
                {savingBase ? tActions('saving') : editingBaseId === 'new' ? t('createBase') : t('saveBase')}
              </button>
              <button onClick={cancelBase} className="px-4 py-2 border border-gray-300 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-50">{tActions('cancel')}</button>
            </div>
          </div>
        ) : (
          <div className="text-sm text-gray-400 py-16 text-center">{t('selectBaseHint')}</div>
        )}
      </Card>
    </div>
  );
}

export function KnowledgeRunbooksAdmin({
  services,
  articles,
  runbooks,
  runbookForm,
  setRunbookForm,
  saveRunbook,
  deleteRunbook,
}: {
  services: ServiceAdminItem[];
  articles: KnowledgeArticle[];
  runbooks: Array<Record<string, unknown>>;
  runbookForm: { service_id: string; kb_article_id: string };
  setRunbookForm: (updater: (prev: { service_id: string; kb_article_id: string }) => { service_id: string; kb_article_id: string }) => void;
  saveRunbook: () => void;
  deleteRunbook: (id: string) => void;
}) {
  const t = useTranslations('pages.admin.knowledgeWorkflows');
  const tActions = useTranslations('common.actions');
  return (
    <Card className="mt-6">
      <p className="text-sm font-semibold text-gray-900 mb-3">{t('runbooksSection')}</p>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-3">
        <select value={runbookForm.service_id} onChange={(e) => setRunbookForm((p) => ({ ...p, service_id: e.target.value }))} className="px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white">
          <option value="">{t('service')}</option>
          {services.map((service) => <option key={service.id} value={service.id}>{service.name}</option>)}
        </select>
        <select value={runbookForm.kb_article_id} onChange={(e) => setRunbookForm((p) => ({ ...p, kb_article_id: e.target.value }))} className="px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white">
          <option value="">{t('article')}</option>
          {articles.map((article) => <option key={article.id} value={article.id}>{article.number} {article.title}</option>)}
        </select>
        <button onClick={saveRunbook} className="px-4 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:bg-primary/90">{t('addRunbook')}</button>
      </div>
      <div className="space-y-2">
        {runbooks.map((runbook) => (
          <div key={String(runbook.id)} className="flex items-center justify-between text-sm border border-gray-200 rounded-lg px-3 py-2">
            <span>{String(runbook.service_name || '')} · {String(runbook.article_number || '')} {String(runbook.article_title || '')}</span>
            <button className="text-xs text-red-600" onClick={() => deleteRunbook(String(runbook.id))}>{tActions('delete')}</button>
          </div>
        ))}
        {runbooks.length === 0 && <p className="text-sm text-gray-400">{t('noRunbooks')}</p>}
      </div>
    </Card>
  );
}
