/* SPDX-License-Identifier: AGPL-3.0-only */
import { useTranslations } from 'use-intl';
import type { FormField } from '../../api/client';
import Card from '../../components/Card';
import CatalogFormTranslationEditor from './CatalogFormTranslationEditor';
import { copyEnglishIntoDraft, type ItemTranslationDraft } from './catalogTranslationModel';

export default function ServiceItemTranslationEditor({
  draft,
  form,
  onChange,
  onRemove,
}: {
  draft: ItemTranslationDraft;
  form: Record<string, unknown>;
  onChange: (next: ItemTranslationDraft) => void;
  onRemove: () => void;
}) {
  const tLoc = useTranslations('pages.admin.catalogLocalization');
  const tFields = useTranslations('common.fields');
  const fields = ((form.form_schema as { fields: FormField[] })?.fields || []);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
      <div className="lg:col-span-2 space-y-4">
        <Card>
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-semibold text-gray-900">{tLoc('translatedCopy')}</h3>
            <div className="flex gap-3">
              <button
                type="button"
                className="text-xs text-primary hover:underline"
                onClick={() => onChange(copyEnglishIntoDraft(draft, {
                  name: String(form.name || ''),
                  short_description: String(form.short_description || ''),
                  description: String(form.description || ''),
                  fields,
                }))}
              >
                {tLoc('copyEnglish')}
              </button>
              <button
                type="button"
                className="text-xs text-red-600 hover:underline"
                onClick={onRemove}
              >
                {tLoc('removeLocale')}
              </button>
            </div>
          </div>
          <label className="block text-xs font-medium text-gray-500 mb-1">{tFields('name')}</label>
          <input
            value={draft.name}
            onChange={(e) => onChange({ ...draft, name: e.target.value })}
            className="w-full mb-3 px-3 py-2 border border-gray-300 rounded-lg text-sm"
          />
          <label className="block text-xs font-medium text-gray-500 mb-1">{tFields('shortDescription')}</label>
          <input
            value={draft.short_description}
            onChange={(e) => onChange({ ...draft, short_description: e.target.value })}
            className="w-full mb-3 px-3 py-2 border border-gray-300 rounded-lg text-sm"
          />
          <label className="block text-xs font-medium text-gray-500 mb-1">{tFields('description')}</label>
          <textarea
            value={draft.description}
            onChange={(e) => onChange({ ...draft, description: e.target.value })}
            rows={4}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
          />
        </Card>
        <CatalogFormTranslationEditor
          fields={fields}
          draft={draft}
          onChange={onChange}
        />
      </div>
    </div>
  );
}
