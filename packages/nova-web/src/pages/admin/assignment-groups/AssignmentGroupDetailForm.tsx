/* SPDX-License-Identifier: AGPL-3.0-only */
import { useTranslations } from 'use-intl';
import type { AssignmentGroupItem, CostCenterItem, ProcessItem, RoleItem, UserListItem } from '../../../api/client';
import ChecklistFieldset from './ChecklistFieldset';
import { UserRefPicker } from '../../../components/UserRefPicker';

const inputCls = 'w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-ring focus:border-ring outline-hidden';

export function AssignmentGroupDetailForm({
  isNew,
  error,
  name,
  setName,
  description,
  setDescription,
  olaResponseHours,
  setOlaResponseHours,
  olaResolutionHours,
  setOlaResolutionHours,
  managerId,
  setManagerId,
  costCenterId,
  setCostCenterId,
  parentGroupId,
  setParentGroupId,
  memberQuery,
  setMemberQuery,
  users,
  memberIds,
  onToggleMember,
  processes,
  processIds,
  onToggleProcess,
  roles,
  roleIds,
  onToggleRole,
  isActive,
  setIsActive,
  costCenters,
  otherGroups,
  saving,
  onCancel,
  onSubmit,
}: {
  isNew: boolean;
  error: string;
  name: string;
  setName: (value: string) => void;
  description: string;
  setDescription: (value: string) => void;
  olaResponseHours: string;
  setOlaResponseHours: (value: string) => void;
  olaResolutionHours: string;
  setOlaResolutionHours: (value: string) => void;
  managerId: string;
  setManagerId: (value: string) => void;
  costCenterId: string;
  setCostCenterId: (value: string) => void;
  parentGroupId: string;
  setParentGroupId: (value: string) => void;
  memberQuery: string;
  setMemberQuery: (value: string) => void;
  users: UserListItem[];
  memberIds: string[];
  onToggleMember: (id: string) => void;
  processes: ProcessItem[];
  processIds: string[];
  onToggleProcess: (id: string) => void;
  roles: RoleItem[];
  roleIds: string[];
  onToggleRole: (id: string) => void;
  isActive: boolean;
  setIsActive: (value: boolean) => void;
  costCenters: CostCenterItem[];
  otherGroups: AssignmentGroupItem[];
  saving: boolean;
  onCancel: () => void;
  onSubmit: (e: React.FormEvent) => void;
}) {
  const t = useTranslations('pages.admin.assignmentGroupDetail');
  const tActions = useTranslations('common.actions');
  const tFields = useTranslations('common.fields');
  const tStates = useTranslations('common.states');
  const noneOption = `— ${tStates('none')} —`;

  return (
    <form onSubmit={onSubmit} className="space-y-5">
      {error && (
        <div className="px-4 py-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-sm">{error}</div>
      )}

      <fieldset>
        <legend className="text-sm font-semibold text-gray-700 mb-3">{t('general')}</legend>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <label className="block text-sm font-medium text-gray-600 mb-1">{tFields('name')} *</label>
            <input required type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder={t('placeholderName')} className={inputCls} />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-sm font-medium text-gray-600 mb-1">{tFields('description')}</label>
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} placeholder={t('placeholderDescription')} className={inputCls + ' resize-none'} />
          </div>
        </div>
      </fieldset>

      <fieldset>
        <legend className="text-sm font-semibold text-gray-700 mb-1">{t('ola')}</legend>
        <p className="text-xs text-gray-500 mb-3">{t('olaHint')}</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-600 mb-1">{t('olaResponseHours')}</label>
            <input type="text" inputMode="numeric" value={olaResponseHours} onChange={(e) => setOlaResponseHours(e.target.value)} placeholder={t('olaHoursPlaceholder')} className={inputCls} />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-600 mb-1">{t('olaResolutionHours')}</label>
            <input type="text" inputMode="numeric" value={olaResolutionHours} onChange={(e) => setOlaResolutionHours(e.target.value)} placeholder={t('olaHoursPlaceholder')} className={inputCls} />
          </div>
        </div>
      </fieldset>

      <fieldset>
        <legend className="text-sm font-semibold text-gray-700 mb-3">{t('organization')}</legend>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-600 mb-1">{tFields('manager')}</label>
            <UserRefPicker
              id="assignment-group-manager"
              name="manager_id"
              ariaLabel={tFields('manager')}
              value={managerId}
              onChange={setManagerId}
              placeholder={noneOption}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-600 mb-1">{tFields('costCenter')}</label>
            <select value={costCenterId} onChange={(e) => setCostCenterId(e.target.value)} className={inputCls}>
              <option value="">{noneOption}</option>
              {costCenters.filter((cc) => cc.is_active).map((cc) => (
                <option key={cc.id} value={cc.id}>{cc.code} — {cc.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-600 mb-1">{tFields('parentGroup')}</label>
            <select value={parentGroupId} onChange={(e) => setParentGroupId(e.target.value)} className={inputCls}>
              <option value="">{noneOption}</option>
              {otherGroups.filter((g) => g.is_active).map((g) => (
                <option key={g.id} value={g.id}>{g.name}</option>
              ))}
            </select>
          </div>
        </div>
      </fieldset>

      <div className="mb-2">
        <input
          value={memberQuery}
          onChange={(e) => setMemberQuery(e.target.value)}
          placeholder={tFields('search')}
          className={inputCls}
        />
      </div>
      <ChecklistFieldset
        legend={t('members', { count: memberIds.length })}
        options={users.map((u) => ({ id: u.id, label: u.display_name, secondary: u.email }))}
        selectedIds={memberIds}
        onToggle={onToggleMember}
      />

      <ChecklistFieldset
        legend={t('processes', { count: processIds.length })}
        options={processes.filter((p) => p.is_active).map((p) => ({ id: p.id, label: p.name }))}
        selectedIds={processIds}
        onToggle={onToggleProcess}
        emptyMessage={t('noProcesses')}
      />

      <ChecklistFieldset
        legend={t('roles', { count: roleIds.length })}
        options={roles.filter((r) => r.is_active).map((r) => ({ id: r.id, label: r.name }))}
        selectedIds={roleIds}
        onToggle={onToggleRole}
        emptyMessage={t('noRoles')}
      />

      {!isNew && (
        <fieldset>
          <legend className="text-sm font-semibold text-gray-700 mb-3">{tFields('status')}</legend>
          <label className="flex items-center gap-3 cursor-pointer">
            <div className="relative">
              <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} className="sr-only peer" />
              <div className="w-10 h-5 bg-gray-200 rounded-full peer-checked:bg-primary transition-colors" />
              <div className="absolute left-0.5 top-0.5 w-4 h-4 bg-white rounded-full shadow-sm peer-checked:translate-x-5 transition-transform" />
            </div>
            <span className="text-sm text-gray-700">{isActive ? tStates('active') : tStates('inactive')}</span>
          </label>
        </fieldset>
      )}

      <div className="flex items-center justify-end gap-3">
        <button
          type="button"
          onClick={onCancel}
          className="px-4 py-2 text-sm font-medium text-gray-600 hover:text-gray-800 transition-colors"
        >
          {tActions('cancel')}
        </button>
        <button
          type="submit"
          disabled={saving}
          className="px-5 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:bg-primary/90 disabled:opacity-50 transition-colors"
        >
          {saving ? tActions('saving') : isNew ? t('createGroup') : t('saveChanges')}
        </button>
      </div>
    </form>
  );
}
