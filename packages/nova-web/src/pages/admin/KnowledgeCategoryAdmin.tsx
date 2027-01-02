/* SPDX-License-Identifier: AGPL-3.0-only */
import { useTranslations } from 'use-intl';
import type { KnowledgeBase, KnowledgeCategory, KnowledgeCategoryTranslation } from '../../api/client';
import Card from '../../components/Card';
import CatalogLocaleTabs from './CatalogLocaleTabs';
import type { CatalogEditorLocale } from './catalogEditorLocale';

export type KnowledgeCategoryForm = {
  name: string;
  description: string;
  parent_id: string;
  knowledge_base_id: string;
  is_active: boolean;
  translations: KnowledgeCategoryTranslation[];
};

export function KnowledgeCategoryAdmin({
  categories,
  bases,
  categoryLabelById,
  editingCategoryId,
  categoryForm,
  setCategoryForm,
  savingCategory,
  startNewCategory,
  startEditCategory,
  saveCategory,
  deleteCategory,
  cancelCategory,
  activeLocale,
  setActiveLocale,
}: {
  categories: KnowledgeCategory[];
  bases: KnowledgeBase[];
  categoryLabelById: Map<string, string>;
  editingCategoryId: string | 'new' | null;
  categoryForm: KnowledgeCategoryForm;
  setCategoryForm: (updater: (prev: KnowledgeCategoryForm) => KnowledgeCategoryForm) => void;
  savingCategory: boolean;
  startNewCategory: () => void;
  startEditCategory: (id: string) => void;
  saveCategory: () => void;
  deleteCategory: (id: string) => void;
  cancelCategory: () => void;
  activeLocale: CatalogEditorLocale;
  setActiveLocale: (locale: CatalogEditorLocale) => void;
}) {
  const t = useTranslations('pages.admin.knowledgeWorkflows');
  const tActions = useTranslations('common.actions');
  const tFields = useTranslations('common.fields');
  const tStates = useTranslations('common.states');

  return (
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
            <CatalogLocaleTabs
              activeLocale={activeLocale}
              filledLocales={categoryForm.translations.map((row) => row.locale)}
              onSelect={setActiveLocale}
            />
            {activeLocale !== 'en' ? (
              <KnowledgeCategoryTranslationFields
                locale={activeLocale}
                translations={categoryForm.translations}
                englishName={categoryForm.name}
                englishDescription={categoryForm.description}
                setCategoryForm={setCategoryForm}
                setActiveLocale={setActiveLocale}
              />
            ) : (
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
            )}
            <div className="flex items-center gap-3">
              <button
                onClick={saveCategory}
                disabled={savingCategory || !categoryForm.name.trim()}
                className="px-4 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:bg-primary/90 disabled:opacity-50"
              >
                {savingCategory ? tActions('saving') : editingCategoryId === 'new' ? t('createCategory') : t('saveCategory')}
              </button>
              <button
                onClick={cancelCategory}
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
  );
}

function KnowledgeCategoryTranslationFields({
  locale,
  translations,
  englishName,
  englishDescription,
  setCategoryForm,
  setActiveLocale,
}: {
  locale: Exclude<CatalogEditorLocale, 'en'>;
  translations: KnowledgeCategoryTranslation[];
  englishName: string;
  englishDescription: string;
  setCategoryForm: (updater: (prev: KnowledgeCategoryForm) => KnowledgeCategoryForm) => void;
  setActiveLocale: (locale: CatalogEditorLocale) => void;
}) {
  const t = useTranslations('pages.admin.catalogLocalization');
  const tFields = useTranslations('common.fields');
  const draft = translations.find((row) => row.locale === locale);
  if (!draft) {
    return (
      <button
        type="button"
        onClick={() => setCategoryForm((prev) => ({
          ...prev,
          translations: [...prev.translations, { locale, name: '', description: '' }],
        }))}
        className="px-3 py-1.5 text-sm text-primary border border-primary/30 rounded-lg"
      >
        {t('addTranslation')}
      </button>
    );
  }
  return (
    <div className="space-y-2">
      <div className="flex gap-3">
        <button
          type="button"
          className="text-xs text-primary hover:underline"
          onClick={() => setCategoryForm((prev) => ({
            ...prev,
            translations: prev.translations.map((row) => (
              row.locale === locale ? { ...row, name: englishName, description: englishDescription } : row
            )),
          }))}
        >
          {t('copyEnglish')}
        </button>
        <button
          type="button"
          className="text-xs text-red-600 hover:underline"
          onClick={() => {
            setCategoryForm((prev) => ({
              ...prev,
              translations: prev.translations.filter((row) => row.locale !== locale),
            }));
            setActiveLocale('en');
          }}
        >
          {t('removeLocale')}
        </button>
      </div>
      <label className="block text-xs font-medium text-gray-500">{tFields('name')}</label>
      <input
        value={draft.name || ''}
        onChange={(e) => setCategoryForm((prev) => ({
          ...prev,
          translations: prev.translations.map((row) => row.locale === locale ? { ...row, name: e.target.value } : row),
        }))}
        className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
      />
      <label className="block text-xs font-medium text-gray-500">{tFields('description')}</label>
      <textarea
        value={draft.description || ''}
        onChange={(e) => setCategoryForm((prev) => ({
          ...prev,
          translations: prev.translations.map((row) => row.locale === locale ? { ...row, description: e.target.value } : row),
        }))}
        rows={3}
        className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
      />
    </div>
  );
}
