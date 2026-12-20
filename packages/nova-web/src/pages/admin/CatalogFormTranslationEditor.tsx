/* SPDX-License-Identifier: AGPL-3.0-only */
import { useTranslations } from 'use-intl';
import type { FormField } from '../../api/client';
import Card from '../../components/Card';
import type { ItemTranslationDraft } from './catalogTranslationModel';

export default function CatalogFormTranslationEditor({
  fields,
  draft,
  onChange,
}: {
  fields: FormField[];
  draft: ItemTranslationDraft;
  onChange: (draft: ItemTranslationDraft) => void;
}) {
  const t = useTranslations('pages.admin.catalogLocalization');
  const labels = draft.form_labels.fields || {};

  const updateField = (fieldName: string, patch: Record<string, unknown>) => {
    onChange({
      ...draft,
      form_labels: {
        fields: {
          ...labels,
          [fieldName]: { ...(labels[fieldName] || {}), ...patch },
        },
      },
    });
  };

  if (fields.length === 0) {
    return <p className="text-sm text-gray-500">{t('noFormFields')}</p>;
  }

  return (
    <Card>
      <h3 className="font-semibold text-gray-900 mb-3">{t('formCopy')}</h3>
      <div className="space-y-4">
        {fields.map((field) => {
          const current = labels[field.name] || {};
          return (
            <div key={field.name} className="rounded-lg border border-gray-200 p-3 space-y-2">
              <p className="text-xs font-medium text-gray-500">{field.name}</p>
              <input
                value={current.label || ''}
                onChange={(e) => updateField(field.name, { label: e.target.value })}
                placeholder={field.label || field.name}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
              />
              <input
                value={current.placeholder || ''}
                onChange={(e) => updateField(field.name, { placeholder: e.target.value })}
                placeholder={field.placeholder || t('placeholder')}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
              />
              <input
                value={current.helpText || ''}
                onChange={(e) => updateField(field.name, { helpText: e.target.value })}
                placeholder={field.helpText || t('helpText')}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
              />
              {(field.options || []).map((option) => (
                <label key={option} className="block text-xs text-gray-600">
                  {option}
                  <input
                    value={current.options?.[option] || ''}
                    onChange={(e) => updateField(field.name, {
                      options: { ...(current.options || {}), [option]: e.target.value },
                    })}
                    className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                  />
                </label>
              ))}
            </div>
          );
        })}
      </div>
    </Card>
  );
}
