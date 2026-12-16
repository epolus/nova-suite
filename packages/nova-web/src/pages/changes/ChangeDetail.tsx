/* SPDX-License-Identifier: AGPL-3.0-only */
import { useEffect, useState } from 'react';
import type { ChangeTransitionInput } from '@nova-suite/shared/schemas';
import { changes } from '@/api/client';
import type { Change } from '@/api/client';
import { useAuth } from '../../context/AuthContext';
import { hasRole } from '../../utils/roles';
import { pirFailureCategory, useChangeDetail } from './useChangeDetail';
import { RecordHeader } from '../../components/RecordHeader';
import CustomFieldsSection from '../../components/CustomFieldsSection';
import RelatedRecordsCard from '../../components/RelatedRecordsCard';
import WorkLogsCard from '../../components/WorkLogsCard';
import ChecklistsCard from '../../components/ChecklistsCard';
import ChangeActivityCard from './ChangeActivityCard';
import Badge from '../../components/Badge';
import Spinner from '../../components/Spinner';
import UnsavedChangesDialog from '../../components/ui/UnsavedChangesDialog';
import { Button } from '../../components/ui/button';
import { formatDateTime } from '../../utils/dateTime';
import { useFieldLabel, useStatusLabel } from '@/i18n/hooks';
import { useTranslations } from 'use-intl';
import { ChangeAssessmentForm } from './ChangeAssessmentForm';
import {
  ChangeApprovalsPanel,
  ChangePlanningPanel,
  ChangeImplementationPanel,
  ChangeReviewPanel,
} from './ChangeDetailPanels';
import { hasInvalidScheduleRange } from './changeSchedule';

export default function ChangeDetailPage() {
  const { user } = useAuth();
  const tChanges = useTranslations('pages.changes');
  const tActions = useTranslations('common.actions');
  const tMaster = useTranslations('common.masterData');
  const fieldLabel = useFieldLabel();
  const tRecords = useTranslations('common.records');
  const statusLabel = useStatusLabel();
  const {
    id,
    isNew,
    loading,
    saving,
    error,
    setError,
    change,
    form,
    setForm,
    customFields,
    setCustomFields,
    types,
    templates,
    templateOptions,
    groups,
    services,
    cis,
    incidentsList,
    problemsList,
    approvals,
    conflicts,
    riskQuestions,
    riskScores,
    setRiskScores,
    riskScore,
    suggestedRiskLevel,
    prevId,
    nextId,
    goTo,
    reload,
    save,
    guardNavigate,
    unsavedDialogOpen,
    unsavedDialogSaving,
    stayOnPage,
    leaveWithoutSaving,
    saveAndLeave,
  } = useChangeDetail();

  const [activeTab, setActiveTab] = useState<'overview' | 'approvals' | 'planning' | 'implementation' | 'review'>('overview');
  const [overrideBlocking, setOverrideBlocking] = useState(false);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
      if (e.key === 'ArrowLeft' && prevId) goTo(prevId);
      if (e.key === 'ArrowRight' && nextId) goTo(nextId);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [prevId, nextId, goTo]);

  const hasRequiredFields =
    !!form.change_type_id &&
    !!form.title.trim() &&
    !!form.assignment_group_id;

  const applyTemplate = (templateId: string) => {
    const tpl = templates.find((t) => t.id === templateId);
    if (!tpl) return;
    setForm((p) => ({
      ...p,
      standard_change_id: tpl.id,
      category: tpl.category || p.category,
      implementation_plan: tpl.implementation_plan_template || p.implementation_plan,
      backout_plan: tpl.backout_plan_template || p.backout_plan,
      test_plan: tpl.test_plan_template || p.test_plan,
      risk_level: tpl.pre_assessed_risk,
    }));
  };

  const runTransition = async (action: ChangeTransitionInput['action']) => {
    if (!id || isNew) return;
    if ((action === 'schedule' || action === 'request_approval' || action === 'approve')
      && hasInvalidScheduleRange(form.scheduled_start, form.scheduled_end)) {
      setError(tChanges('invalidScheduleRange'));
      return;
    }
    try {
      const plannedMinutes = form.planned_downtime_minutes === '' ? null : Number(form.planned_downtime_minutes);
      const actualMinutes = form.actual_downtime_minutes === '' ? null : Number(form.actual_downtime_minutes);
      if (action === 'close') {
        if (form.success !== 'true' && form.success !== 'false') {
          setError(tChanges('pirOutcomeRequired'));
          return;
        }
        if (form.success === 'false' && !form.failure_category) {
          setError(tChanges('pirFailureRequired'));
          return;
        }
        if (plannedMinutes == null || actualMinutes == null || !Number.isInteger(plannedMinutes) || !Number.isInteger(actualMinutes)) {
          setError(tChanges('pirDowntimeRequired'));
          return;
        }
      }
      await changes.transition(id, {
        action,
        scheduled_start: form.scheduled_start ? new Date(form.scheduled_start).toISOString() : null,
        scheduled_end: form.scheduled_end ? new Date(form.scheduled_end).toISOString() : null,
        override_blocking_conflicts: overrideBlocking && (action === 'schedule' || action === 'request_approval'),
        ...(action === 'close' ? {
          success: form.success === 'true',
          failure_category: form.success === 'false' ? pirFailureCategory(form.failure_category) : null,
          planned_downtime_minutes: plannedMinutes,
          actual_downtime_minutes: actualMinutes,
          review_notes: form.review_notes || null,
        } : {}),
      });
      await reload();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : tChanges('transitionFailed'));
    }
  };

  const decideApproval = async (approvalId: string, decision: 'approved' | 'rejected' | 'waived') => {
    if (!id || isNew) return;
    try {
      await changes.decideApproval(id, approvalId, decision);
      await reload();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : tChanges('approvalDecisionFailed'));
    }
  };

  if (loading) return <Spinner />;

  const inputCls = 'w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-hidden';
  const selectCls = `${inputCls} bg-white`;
  const textareaCls = `${inputCls} resize-none`;

  const tabs = [
    { key: 'overview' as const, label: tChanges('tabs.assessment') },
    { key: 'approvals' as const, label: `${tChanges('tabs.approvals')}${approvals.length ? ` (${approvals.length})` : ''}` },
    { key: 'planning' as const, label: tChanges('tabs.planning') },
    { key: 'implementation' as const, label: tChanges('tabs.implementation') },
    { key: 'review' as const, label: tChanges('tabs.review') },
  ];
  const allowedActions = !isNew ? (change?.allowed_actions || []) : [];
  const changeTypeName = types.find((t) => t.id === form.change_type_id)?.name || change?.change_type_name || '';
  const canOverrideBlocking = changeTypeName.toLowerCase() === 'emergency'
    && (hasRole(user?.roles, 'admin') || hasRole(user?.roles, 'change_manager'))
    && (allowedActions.includes('schedule') || allowedActions.includes('request_approval'));
  const canRequestApprovalFromForm =
    !!form.implementation_plan.trim()
    && !!form.scheduled_start
    && !!form.scheduled_end
    && (form.affected_cis.length > 0 || !!form.service_id);
  const showAssessmentHint =
    !isNew
    && change?.status === 'assessment'
    && !allowedActions.includes('request_approval');
  const actionMeta: Record<string, { label: string; variant?: 'outline' | 'warning' }> = {
    submit_assessment: { label: tChanges('actions.submitAssessment'), variant: 'outline' },
    request_approval: { label: tChanges('actions.requestApproval'), variant: 'outline' },
    approve: { label: tActions('approve'), variant: 'outline' },
    reject: { label: tActions('reject'), variant: 'warning' },
    start_planning: { label: tChanges('actions.startPlanning'), variant: 'outline' },
    schedule: { label: tChanges('actions.schedule'), variant: 'outline' },
    start_implementation: { label: tChanges('actions.startImplementation'), variant: 'outline' },
    mark_implemented: { label: tChanges('actions.markImplemented'), variant: 'outline' },
    start_review: { label: tChanges('actions.startReview'), variant: 'outline' },
    close: { label: tChanges('actions.close'), variant: 'outline' },
    cancel: { label: tChanges('actions.cancel'), variant: 'warning' },
  };

  return (
    <>
      <UnsavedChangesDialog
        open={unsavedDialogOpen}
        saving={unsavedDialogSaving}
        onStay={stayOnPage}
        onLeave={leaveWithoutSaving}
        onSaveAndLeave={saveAndLeave}
      />
      <RecordHeader
        onBack={() => guardNavigate('/changes')}
        backLabel={tChanges('backToList')}
        eyebrow={tRecords('change')}
        number={isNew ? null : change?.number}
        title={isNew ? tChanges('newChange') : (form.title || change?.title || tChanges('title'))}
        meta={change ? (
          <>
            <Badge value={change.status} />
            <Badge value={change.priority} />
          </>
        ) : undefined}
        details={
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
                <select value={form.change_type_id} onChange={(e) => setForm((p) => ({ ...p, change_type_id: e.target.value, standard_change_id: '' }))} className={selectCls}>
                  <option value="">{tChanges('selectType')}</option>
                  {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-gray-500">{tChanges('standardTemplate')}</label>
                <select value={form.standard_change_id} onChange={(e) => applyTemplate(e.target.value)} className={selectCls}>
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
        }
        secondary={
          <>
            {canOverrideBlocking && (
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={overrideBlocking}
                  onChange={(e) => setOverrideBlocking(e.target.checked)}
                />
                {tChanges('overrideBlockingConflicts')}
              </label>
            )}
            {!isNew && allowedActions.map((action) => {
              const typedAction = action as ChangeTransitionInput['action'];
              const meta = actionMeta[typedAction];
              if (!meta) return null;
              return (
                <Button
                  key={typedAction}
                  variant={meta.variant || 'outline'}
                  onClick={() => runTransition(typedAction)}
                >
                  {meta.label}
                </Button>
              );
            })}
          </>
        }
        primary={
          <Button onClick={save} disabled={saving || !hasRequiredFields}>
            {saving ? tActions('saving') : isNew ? tChanges('createChange') : tMaster('saveChanges')}
          </Button>
        }
        icons={
          <>
            <Button variant="outline" size="icon" onClick={() => prevId && goTo(prevId)} disabled={!prevId || isNew} title={tMaster('previousEntity', { entity: tChanges('title') })} aria-label={tMaster('previousEntity', { entity: tChanges('title') })}>&#8592;</Button>
            <Button variant="outline" size="icon" onClick={() => nextId && goTo(nextId)} disabled={!nextId || isNew} title={tMaster('nextEntity', { entity: tChanges('title') })} aria-label={tMaster('nextEntity', { entity: tChanges('title') })}>&#8594;</Button>
          </>
        }
      />

      {error && (
        <div className="mb-4 px-4 py-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700 font-medium">{error}</div>
      )}
      {showAssessmentHint && (
        <div className="mb-4 px-4 py-3 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-800">
          <p className="font-medium mb-1">{tChanges('assessmentHintTitle')}</p>
          <p className="text-xs">{tChanges('assessmentHintBody')}</p>
          {canRequestApprovalFromForm && (
            <p className="text-xs mt-1 font-medium">{tChanges('assessmentHintReady')}</p>
          )}
        </div>
      )}

      {/* ── Tab navigation (existing changes only) ── */}
      {!isNew && (
        <div className="flex flex-wrap gap-2 mb-6">
          {tabs.map((t) => (
            <button
              key={t.key}
              onClick={() => setActiveTab(t.key)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                activeTab === t.key ? 'bg-indigo-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}

      {/* ── Assessment / main form ── */}
      {(isNew || activeTab === 'overview') && (
        <ChangeAssessmentForm
          form={form}
          setForm={setForm}
          customFields={customFields}
          setCustomFields={setCustomFields}
          isNew={isNew}
          services={services}
          cis={cis}
          incidentsList={incidentsList}
          problemsList={problemsList}
          change={change}
          riskQuestions={riskQuestions}
          riskScores={riskScores}
          setRiskScores={setRiskScores}
          riskScore={riskScore}
          suggestedRiskLevel={suggestedRiskLevel}
          inputCls={inputCls}
          selectCls={selectCls}
          textareaCls={textareaCls}
        />
      )}

      {/* ── Approvals tab ── */}
      {!isNew && activeTab === 'approvals' && (
        <ChangeApprovalsPanel approvals={approvals} decideApproval={decideApproval} />
      )}

      {/* ── Planning tab ── */}
      {!isNew && activeTab === 'planning' && (
        <ChangePlanningPanel conflicts={conflicts} />
      )}

      {/* ── Implementation tab ── */}
      {!isNew && activeTab === 'implementation' && (
        <ChangeImplementationPanel form={form} setForm={setForm} textareaCls={textareaCls} />
      )}

      {/* ── Review tab ── */}
      {!isNew && activeTab === 'review' && (
        <ChangeReviewPanel
          form={form}
          setForm={setForm}
          inputCls={inputCls}
          selectCls={selectCls}
          textareaCls={textareaCls}
          changeId={id}
          savedUnsuccessful={change?.success === false}
        />
      )}

      {!isNew && id && (
        <div className="mt-6 space-y-6">
          <RelatedRecordsCard entityType="change" entityId={id} />
          <WorkLogsCard entityType="change" entityId={id} />
          <ChecklistsCard entityType="change" entityId={id} readonly={change?.status === 'implemented' || change?.status === 'closed'} />
          <ChangeActivityCard key={change?.updated_at || id} changeId={id} readonly={change?.status === 'closed' || change?.status === 'cancelled'} />
        </div>
      )}

    </>
  );
}
