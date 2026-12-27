/* SPDX-License-Identifier: AGPL-3.0-only */
import type { Change } from '@/api/client';
import CustomFieldsSection from '../../components/CustomFieldsSection';
import Badge from '../../components/Badge';
import { formatDateTime } from '../../utils/dateTime';
import { useFieldLabel, useStatusLabel } from '@/i18n/hooks';
import { useTranslations } from 'use-intl';
import { selectableChangeTypes } from './changeTypeOptions';
import type { useChangeDetail } from './useChangeDetail';

type Detail = ReturnType<typeof useChangeDetail>;

export function ChangeHeaderDetails({
  change,
  isNew,
  form,
  setForm,
  types,
  templateOptions,
  groups,
  customFields,
  setCustomFields,
  applyTemplate,
  classificationLocked,
}: {
  change: Detail['change'];
  isNew: boolean;
  form: Detail['form'];
  setForm: Detail['setForm'];
  types: Detail['types'];
  templateOptions: Detail['templateOptions'];
  groups: Detail['groups'];
  customFields: Detail['customFields'];
  setCustomFields: Detail['setCustomFields'];
  applyTemplate: (templateId: string) => void;
  classificationLocked: boolean;
}) {
  const tChanges = useTranslations('pages.changes');
  const typeOptions = selectableChangeTypes(types, isNew ? undefined : form.change_type_id);
  const fieldLabel = useFieldLabel();
  const statusLabel = useStatusLabel();
  const inputCls = 'w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-ring focus:border-ring outline-hidden';
  const selectCls = `${inputCls} bg-white`;

  return (
    <div>
      {change && (
        <div className="mb-4 flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
          <Badge value={change.stage} />
          {change.change_type_name ? <span>{change.change_type_name}</span> : null}
          <span className="ml-auto text-xs">{tChanges('updatedAt', { time: formatDateTime(change.updated_at) })}</span>
        </div>
      )}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4 [&>*]:min-w-0">
        <div>
          <label className="mb-1 block text-xs font-medium text-gray-500">{tChanges('changeType')} <span className="text-red-500">*</span></label>
          <select
            value={form.change_type_id}
            onChange={(e) => setForm((p) => ({ ...p, change_type_id: e.target.value, standard_change_id: '' }))}
            className={selectCls}
            disabled={classificationLocked}
          >
            <option value="">{tChanges('selectType')}</option>
            {typeOptions.map((t) => (
              <option key={t.id} value={t.id}>
                {t.is_active ? t.name : tChanges('inactiveTypeOption', { name: t.name })}
              </option>
            ))}
          </select>
          {classificationLocked && (
            <p className="mt-1 text-xs text-gray-500">{tChanges('changeTypeLocked')}</p>
          )}
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-gray-500">{tChanges('standardTemplate')}</label>
          <select
            value={form.standard_change_id}
            onChange={(e) => applyTemplate(e.target.value)}
            className={selectCls}
            disabled={classificationLocked}
          >
            <option value="">{tChanges('noTemplate')}</option>
            {templateOptions.map((t) => (
              <option key={t.id} value={t.id}>
                {t.success_rate == null
                  ? t.name
                  : tChanges('templateWithRate', { name: t.name, rate: Number(t.success_rate).toFixed(2) })}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-gray-500">{tChanges('risk')}</label>
          <select value={form.risk_level} onChange={(e) => setForm((p) => ({ ...p, risk_level: e.target.value as Change['risk_level'] }))} className={selectCls}>
            {['low', 'medium', 'high', 'very_high'].map((x) => <option key={x} value={x}>{tChanges(`riskLevels.${x === 'very_high' ? 'veryHigh' : x}` as 'riskLevels.low')}</option>)}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-gray-500">{fieldLabel('priority')}</label>
          <select value={form.priority} onChange={(e) => setForm((p) => ({ ...p, priority: e.target.value as Change['priority'] }))} className={selectCls}>
            {['low', 'medium', 'high', 'critical'].map((x) => <option key={x} value={x}>{statusLabel(x)}</option>)}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-gray-500">{fieldLabel('assignmentGroup')} <span className="text-red-500">*</span></label>
          <select value={form.assignment_group_id} onChange={(e) => setForm((p) => ({ ...p, assignment_group_id: e.target.value }))} className={selectCls}>
            <option value="">{tChanges('selectAssignmentGroup')}</option>
            {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-gray-500">{fieldLabel('category')}</label>
          <input value={form.category} onChange={(e) => setForm((p) => ({ ...p, category: e.target.value }))} className={inputCls} placeholder={fieldLabel('category')} />
        </div>
      </div>
      <div className="mt-4">
        <CustomFieldsSection
          entityType="change"
          section="summary"
          values={customFields}
          onChange={setCustomFields}
          mode={isNew ? 'create' : 'all'}
        />
      </div>
    </div>
  );
}
