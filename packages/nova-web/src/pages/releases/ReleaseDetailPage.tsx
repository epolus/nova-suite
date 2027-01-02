/* SPDX-License-Identifier: AGPL-3.0-only */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useTranslations } from 'use-intl';
import { releases } from '@/api/client';
import type { Release, ReleaseChangeLink, ReleaseCiLink, ReleaseEnvironment } from '@/api/client';
import { ReleaseChangesCard, ReleaseCisCard } from './ReleaseLinksCard';
import { RecordHeader } from '@/components/RecordHeader';
import Card from '@/components/Card';
import Badge from '@/components/Badge';
import Spinner from '@/components/Spinner';
import UnsavedChangesDialog from '@/components/ui/UnsavedChangesDialog';
import UserDateTimeInput from '@/components/UserDateTimeInput';
import { Button } from '@/components/ui/button';
import { UserRefPicker } from '@/components/UserRefPicker';
import CustomFieldsSection from '@/components/CustomFieldsSection';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';
import { useStatusLabel } from '@/i18n/hooks';
import { toDatetimeLocalValue } from '@/utils/dateTime';
import { useAuth } from '@/context/AuthContext';
import { isAgentRole } from '@/utils/roles';

const EMPTY_FORM = {
  title: '',
  description: '',
  status: 'planned',
  release_type: 'minor',
  risk_level: 'medium',
  planned_start: '',
  planned_end: '',
  owner_user_id: '',
  validation_notes: '',
  rollback_plan: '',
  custom_fields: {} as Record<string, unknown>,
};

const ENV_STATUSES = ['planned', 'in_progress', 'deployed', 'failed', 'rolled_back'] as const;

export default function ReleaseDetailPage() {
  const { id } = useParams<{ id: string }>();
  const isNew = !id || id === 'new';
  const navigate = useNavigate();
  const { user } = useAuth();
  const canManage = isAgentRole(user?.roles);
  const t = useTranslations('pages.releases');
  const tActions = useTranslations('common.actions');
  const tFields = useTranslations('common.fields');
  const statusLabel = useStatusLabel();

  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [number, setNumber] = useState('');
  const [form, setForm] = useState({ ...EMPTY_FORM, owner_user_id: user?.id || '' });
  const [baseline, setBaseline] = useState(form);
  const [linkedChanges, setLinkedChanges] = useState<ReleaseChangeLink[]>([]);
  const [linkedCis, setLinkedCis] = useState<ReleaseCiLink[]>([]);
  const [environments, setEnvironments] = useState<ReleaseEnvironment[]>([]);
  const [envName, setEnvName] = useState('');

  const applyRelease = (release: Release) => {
    const next = {
      title: release.title,
      description: release.description || '',
      status: release.status,
      release_type: release.release_type,
      risk_level: release.risk_level,
      planned_start: toDatetimeLocalValue(release.planned_start),
      planned_end: toDatetimeLocalValue(release.planned_end),
      owner_user_id: release.owner_user_id || '',
      validation_notes: release.validation_notes || '',
      rollback_plan: release.rollback_plan || '',
      custom_fields: release.custom_fields || {},
    };
    setNumber(release.number);
    setForm(next);
    setBaseline(next);
    setLinkedChanges(release.changes || []);
    setLinkedCis(release.cis || []);
    setEnvironments(release.environments || []);
  };

  const [prevId, setPrevId] = useState(id);
  if (id !== prevId) {
    setPrevId(id);
    setLoading(!isNew);
    setError('');
    if (isNew) {
      const next = { ...EMPTY_FORM, owner_user_id: user?.id || '' };
      setForm(next);
      setBaseline(next);
      setNumber('');
      setLinkedChanges([]);
      setLinkedCis([]);
      setEnvironments([]);
    }
  }

  useEffect(() => {
    if (isNew || !id) return;
    let cancelled = false;
    releases.get(id)
      .then((release) => {
        if (cancelled) return;
        applyRelease(release);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : t('loadFailed'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [id, isNew, t]);

  const isDirty = useMemo(
    () => JSON.stringify(form) !== JSON.stringify(baseline),
    [baseline, form],
  );

  const saveRef = useRef<() => Promise<boolean>>(async () => false);
  const {
    dialogOpen,
    saving: dialogSaving,
    guardNavigate,
    allowNextNavigation,
    stayOnPage,
    leaveWithoutSaving,
    saveAndLeave,
  } = useUnsavedChangesGuard({
    isDirty,
    onSave: useCallback(() => saveRef.current(), []),
  });

  const handleSave = useCallback(async (): Promise<boolean> => {
    if (!form.title.trim()) {
      setError(t('titleRequired'));
      return false;
    }
    setSaving(true);
    setError('');
    try {
      const payload = {
        title: form.title.trim(),
        description: form.description || null,
        status: form.status,
        release_type: form.release_type,
        risk_level: form.risk_level,
        planned_start: form.planned_start ? new Date(form.planned_start).toISOString() : null,
        planned_end: form.planned_end ? new Date(form.planned_end).toISOString() : null,
        owner_user_id: form.owner_user_id || null,
        validation_notes: form.validation_notes || null,
        rollback_plan: form.rollback_plan || null,
        custom_fields: form.custom_fields,
      };
      if (isNew) {
        const created = await releases.create(payload as Parameters<typeof releases.create>[0]);
        allowNextNavigation();
        navigate(`/releases/${created.id}`);
      } else if (id) {
        const updated = await releases.update(id, payload as Parameters<typeof releases.update>[1]);
        applyRelease(updated);
      }
      return true;
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('saveFailed'));
      return false;
    } finally {
      setSaving(false);
    }
  }, [allowNextNavigation, form, id, isNew, navigate, t]);

  useEffect(() => {
    saveRef.current = handleSave;
  });

  const mutate = async (fn: () => Promise<Release>) => {
    setError('');
    try {
      applyRelease(await fn());
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('saveFailed'));
    }
  };

  if (loading) return <Spinner />;

  const inputCls = 'w-full px-3 py-2 border border-gray-200 rounded-lg text-sm outline-hidden focus:ring-2 focus:ring-ring';
  const textareaCls = `${inputCls} resize-none`;

  return (
    <>
      <UnsavedChangesDialog
        open={dialogOpen}
        saving={dialogSaving}
        onStay={stayOnPage}
        onLeave={leaveWithoutSaving}
        onSaveAndLeave={saveAndLeave}
      />
      <RecordHeader
        onBack={() => guardNavigate('/releases')}
        backLabel={t('backToList')}
        eyebrow={t('title')}
        number={isNew ? null : number}
        title={isNew ? t('newRelease') : form.title || t('title')}
        meta={!isNew ? <Badge value={form.status} /> : undefined}
        primary={canManage ? (
          <Button onClick={() => { void handleSave(); }} disabled={saving}>{saving ? tActions('saving') : tActions('save')}</Button>
        ) : undefined}
      />
      {error && <div className="mb-4 px-4 py-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">{error}</div>}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <Card>
            <div className="grid gap-4">
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">{tFields('title')} *</label>
                <input value={form.title} onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))} className={inputCls} disabled={!canManage} />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">{t('descriptionLabel')}</label>
                <textarea value={form.description} onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))} rows={4} className={textareaCls} disabled={!canManage} />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1">{t('status')}</label>
                  <select value={form.status} onChange={(e) => setForm((p) => ({ ...p, status: e.target.value }))} className={inputCls} disabled={!canManage}>
                    <option value="planned">{statusLabel('planned')}</option>
                    <option value="in_progress">{statusLabel('in_progress')}</option>
                    <option value="deployed">{statusLabel('deployed')}</option>
                    <option value="cancelled">{statusLabel('cancelled')}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1">{t('type')}</label>
                  <select value={form.release_type} onChange={(e) => setForm((p) => ({ ...p, release_type: e.target.value }))} className={inputCls} disabled={!canManage}>
                    <option value="major">{t('types.major')}</option>
                    <option value="minor">{t('types.minor')}</option>
                    <option value="emergency">{t('types.emergency')}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1">{t('risk')}</label>
                  <select value={form.risk_level} onChange={(e) => setForm((p) => ({ ...p, risk_level: e.target.value }))} className={inputCls} disabled={!canManage}>
                    <option value="low">{t('risks.low')}</option>
                    <option value="medium">{t('risks.medium')}</option>
                    <option value="high">{t('risks.high')}</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1">{t('plannedStart')}</label>
                  <UserDateTimeInput value={form.planned_start} onChange={(v) => setForm((p) => ({ ...p, planned_start: v }))} className={inputCls} />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1">{t('plannedEnd')}</label>
                  <UserDateTimeInput value={form.planned_end} onChange={(v) => setForm((p) => ({ ...p, planned_end: v }))} className={inputCls} />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">{t('owner')}</label>
                <UserRefPicker
                  id="release-owner"
                  name="owner_user_id"
                  ariaLabel={t('owner')}
                  value={form.owner_user_id}
                  onChange={(owner_user_id) => setForm((p) => ({ ...p, owner_user_id }))}
                  placeholder={t('selectOwner')}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">{t('validationNotes')}</label>
                <textarea value={form.validation_notes} onChange={(e) => setForm((p) => ({ ...p, validation_notes: e.target.value }))} rows={3} className={textareaCls} disabled={!canManage} />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">{t('rollbackPlan')}</label>
                <textarea value={form.rollback_plan} onChange={(e) => setForm((p) => ({ ...p, rollback_plan: e.target.value }))} rows={3} className={textareaCls} disabled={!canManage} />
              </div>
              <CustomFieldsSection
                entityType="release"
                section="details"
                values={form.custom_fields}
                onChange={(custom_fields) => setForm((p) => ({ ...p, custom_fields }))}
                readonly={!canManage}
                mode={isNew ? 'create' : 'all'}
              />
            </div>
          </Card>

          {!isNew && id && (
            <Card>
              <h3 className="font-semibold text-gray-900 mb-4">{t('environments')}</h3>
              <div className="space-y-3">
                {environments.length === 0 && <p className="text-sm text-gray-400">{t('noEnvironments')}</p>}
                {environments.map((env) => (
                  <div key={env.id} className="flex flex-wrap items-center gap-3 border border-gray-100 rounded-lg p-3">
                    <span className="font-medium text-gray-900">{env.name}</span>
                    <select
                      value={env.status}
                      disabled={!canManage}
                      onChange={(e) => { void mutate(() => releases.updateEnvironment(id, env.id, { status: e.target.value })); }}
                      className="px-2 py-1 border border-gray-200 rounded-md text-sm"
                    >
                      {ENV_STATUSES.map((status) => (
                        <option key={status} value={status}>{t(`envStatus.${status}`)}</option>
                      ))}
                    </select>
                    {canManage && (
                      <Button size="sm" variant="outline" onClick={() => { void mutate(() => releases.removeEnvironment(id, env.id)); }}>
                        {tActions('remove')}
                      </Button>
                    )}
                  </div>
                ))}
              </div>
              {canManage && (
                <div className="mt-4 flex gap-2">
                  <input value={envName} onChange={(e) => setEnvName(e.target.value)} placeholder={t('environmentName')} className={inputCls} />
                  <Button
                    variant="outline"
                    onClick={() => {
                      if (!envName.trim()) return;
                      void mutate(async () => {
                        const next = await releases.addEnvironment(id, { name: envName.trim() });
                        setEnvName('');
                        return next;
                      });
                    }}
                  >
                    {t('addEnvironment')}
                  </Button>
                </div>
              )}
            </Card>
          )}
        </div>

        {!isNew && id && (
          <div className="space-y-6">
            <ReleaseChangesCard
              releaseId={id}
              linkedChanges={linkedChanges}
              canManage={canManage}
              onUpdated={applyRelease}
              onError={setError}
            />
            <ReleaseCisCard
              releaseId={id}
              linkedCis={linkedCis}
              canManage={canManage}
              onUpdated={applyRelease}
              onError={setError}
            />
          </div>
        )}
      </div>
    </>
  );
}
