/* SPDX-License-Identifier: AGPL-3.0-only */
import type { Dispatch, SetStateAction } from 'react';
import type { AssignmentGroupItem, CI, Problem } from '@/api/client';
import { SearchableDropdown } from '@/components/SearchableDropdown';
import { formatDateTime } from '../../utils/dateTime';
import { useFieldLabel, useImpactUrgencyLabel, useStatusLabel } from '@/i18n/hooks';
import { useTranslations } from 'use-intl';
import type { EMPTY_PROBLEM_FORM } from './useProblemDetail';

type ProblemFormState = typeof EMPTY_PROBLEM_FORM;

export function ProblemSummaryCard({
  form,
  setForm,
  problem,
  groups,
  ciItems,
  inputCls,
  selectCls,
}: {
  form: ProblemFormState;
  setForm: Dispatch<SetStateAction<ProblemFormState>>;
  problem: Problem | null;
  groups: AssignmentGroupItem[];
  ciItems: CI[];
  inputCls: string;
  selectCls: string;
}) {
  const tProblems = useTranslations('pages.problems');
  const fieldLabel = useFieldLabel();
  const { impact: impactLabel, urgency: urgencyLabel } = useImpactUrgencyLabel();
  const statusLabel = useStatusLabel();
  const selectedGroup = groups.find((group) => group.id === form.assignment_group_id);
  const members = [...(selectedGroup?.members || [])];
  if (form.assigned_to && !members.some((member) => member.id === form.assigned_to)) {
    members.push({
      id: form.assigned_to,
      display_name: problem?.assigned_to_name || form.assigned_to,
    });
  }

  const problemStatusLabel = (s: string) => {
    const key = s.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase()) as
      | 'new'
      | 'investigating'
      | 'rootCauseIdentified'
      | 'fixInProgress'
      | 'resolved'
      | 'closed'
      | 'knownError'
      | 'cancelled';
    return tProblems(`statuses.${key}` as 'statuses.new');
  };

  return (
    <div className="grid min-w-0 grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4 [&>*]:min-w-0">
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">{fieldLabel('status')}</label>
          <p className="text-sm text-gray-900 mt-0.5">{problemStatusLabel(form.status)}</p>
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">{fieldLabel('priority')}</label>
          <p className="text-sm text-gray-900 mt-0.5 capitalize">{statusLabel(problem?.priority || 'medium')}</p>
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">{fieldLabel('impact')}</label>
          <select value={form.impact} onChange={(e) => setForm((p) => ({ ...p, impact: e.target.value as Problem['impact'] }))} className={selectCls}>
            {['low', 'medium', 'high'].map((s) => <option key={s} value={s}>{impactLabel(s)}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">{fieldLabel('urgency')}</label>
          <select value={form.urgency} onChange={(e) => setForm((p) => ({ ...p, urgency: e.target.value as Problem['urgency'] }))} className={selectCls}>
            {['low', 'medium', 'high'].map((s) => <option key={s} value={s}>{urgencyLabel(s)}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">{fieldLabel('category')}</label>
          <input value={form.category} onChange={(e) => setForm((p) => ({ ...p, category: e.target.value }))} className={inputCls} placeholder={fieldLabel('category')} />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">
            {fieldLabel('assignmentGroup')} <span className="text-red-500">*</span>
          </label>
          <select
            value={form.assignment_group_id}
            onChange={(e) => {
              const nextGroupId = e.target.value;
              setForm((p) => ({
                ...p,
                assignment_group_id: nextGroupId,
                assigned_to: nextGroupId === p.assignment_group_id ? p.assigned_to : '',
              }));
            }}
            className={selectCls}
          >
            <option value="">{tProblems('selectAssignmentGroup')}</option>
            {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">{fieldLabel('assignedTo')}</label>
          <select value={form.assigned_to} onChange={(e) => setForm((p) => ({ ...p, assigned_to: e.target.value }))} className={selectCls}>
            <option value="">{tProblems('unassigned')}</option>
            {members.map((member) => <option key={member.id} value={member.id}>{member.display_name}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">{tProblems('affectedCi')}</label>
          <SearchableDropdown<CI>
            items={ciItems}
            selectedId={form.affected_ci}
            onSelect={(ciId) => setForm((p) => ({ ...p, affected_ci: ciId }))}
            onClear={() => setForm((p) => ({ ...p, affected_ci: '' }))}
            getItemId={(ci) => ci.id}
            getDisplayText={(ci) => ci.display_name || ci.name}
            fallbackDisplayText={problem?.affected_ci_name || ''}
            placeholder={tProblems('searchCi')}
            ariaLabel={tProblems('affectedCi')}
            renderItem={(ci) => ci.display_name || ci.name}
          />
        </div>
        {problem && (
          <>
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">{tProblems('reportedBy')}</label>
              <p className="text-sm text-gray-900 mt-0.5">{problem.reported_by_name || '—'}</p>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">{tProblems('lastUpdated')}</label>
              <p className="text-sm text-gray-900 mt-0.5">{formatDateTime(problem.updated_at)}</p>
            </div>
            {problem.resolution_code && (
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">{tProblems('resolutionCode')}</label>
                <p className="text-sm text-gray-900 mt-0.5">{tProblems(`resolutionCodes.${problem.resolution_code}` as 'resolutionCodes.fix_applied')}</p>
              </div>
            )}
            {problem.duplicate_of_number && (
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">{tProblems('duplicateOf')}</label>
                <p className="text-sm text-gray-900 mt-0.5">{problem.duplicate_of_number}</p>
              </div>
            )}
          </>
        )}
    </div>
  );
}
