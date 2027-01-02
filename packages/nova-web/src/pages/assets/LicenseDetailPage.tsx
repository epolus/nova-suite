/* SPDX-License-Identifier: AGPL-3.0-only */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useTranslations } from 'use-intl';
import { assets, itam } from '@/api/client';
import type { Asset, EntitlementAssignment, SupplierContract } from '@/api/client';
import PageHeader from '@/components/PageHeader';
import Card from '@/components/Card';
import Spinner from '@/components/Spinner';
import UnsavedChangesDialog from '@/components/ui/UnsavedChangesDialog';
import { Button } from '@/components/ui/button';
import UserDateInput from '@/components/UserDateInput';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';

const LICENSE_TYPES = ['perpetual', 'subscription', 'concurrent', 'oem', 'other'] as const;

interface LicenseForm {
  product_name: string;
  license_type: string;
  seats: string;
  contract_id: string;
  expires_at: string;
  notes: string;
}

const EMPTY_FORM: LicenseForm = {
  product_name: '',
  license_type: 'subscription',
  seats: '1',
  contract_id: '',
  expires_at: '',
  notes: '',
};

function dateInput(value: string | null | undefined): string {
  if (!value) return '';
  return String(value).slice(0, 10);
}

export default function LicenseDetailPage() {
  const { id } = useParams<{ id: string }>();
  const isNew = !id;
  const navigate = useNavigate();
  const t = useTranslations('pages.licenses');
  const tActions = useTranslations('common.actions');

  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState(EMPTY_FORM);
  const [baseline, setBaseline] = useState(EMPTY_FORM);
  const [contracts, setContracts] = useState<SupplierContract[]>([]);
  const [assetOptions, setAssetOptions] = useState<Asset[]>([]);
  const [assignments, setAssignments] = useState<EntitlementAssignment[]>([]);
  const [assignAssetId, setAssignAssetId] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    Promise.all([itam.contracts(), assets.list({ limit: '100' })])
      .then(([c, a]) => {
        if (cancelled) return;
        setContracts(c.contracts);
        setAssetOptions(a.assets);
      })
      .catch(() => {
        if (!cancelled) {
          setContracts([]);
          setAssetOptions([]);
        }
      });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (isNew || !id) return;
    let cancelled = false;
    itam.entitlement(id)
      .then((row) => {
        if (cancelled) return;
        const next: LicenseForm = {
          product_name: row.product_name || '',
          license_type: row.license_type,
          seats: String(row.seats_purchased),
          contract_id: row.contract_id || '',
          expires_at: dateInput(row.expires_at),
          notes: row.notes || '',
        };
        setForm(next);
        setBaseline(next);
        setAssignments(row.assignments || []);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : t('loadFailed'));
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [id, isNew, reloadKey, t]);

  const isDirty = useMemo(() => JSON.stringify(form) !== JSON.stringify(baseline), [baseline, form]);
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
    if (isNew && !form.product_name.trim()) {
      setError(t('requiredFields'));
      return false;
    }
    const seatsPurchased = Number(form.seats);
    if (!Number.isInteger(seatsPurchased) || seatsPurchased < 0) {
      setError(t('invalidSeats'));
      return false;
    }
    setSaving(true);
    setError('');
    try {
      if (isNew) {
        const created = await itam.createEntitlement({
          product_name: form.product_name.trim(),
          seats_purchased: seatsPurchased,
          license_type: form.license_type,
          contract_id: form.contract_id || null,
          expires_at: form.expires_at || null,
          notes: form.notes.trim() || null,
        });
        allowNextNavigation();
        navigate(`/licenses/${created.id}`);
      } else if (id) {
        await itam.updateEntitlement(id, {
          seats_purchased: seatsPurchased,
          license_type: form.license_type,
          contract_id: form.contract_id || null,
          expires_at: form.expires_at || null,
          notes: form.notes.trim() || null,
        });
        setBaseline(form);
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

  const assignSeat = async () => {
    if (!id || !assignAssetId) return;
    setSaving(true);
    try {
      await itam.assignSeat(id, { asset_id: assignAssetId });
      setAssignAssetId('');
      setReloadKey((k) => k + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const unassignSeat = async (assignmentId: string) => {
    if (!id) return;
    try {
      await itam.unassignSeat(id, assignmentId);
      setReloadKey((k) => k + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('saveFailed'));
    }
  };

  if (loading) return <Spinner />;

  const inputCls = 'w-full px-3 py-2 border border-gray-200 rounded-lg text-sm outline-hidden focus:ring-2 focus:ring-ring';

  return (
    <>
      <UnsavedChangesDialog
        open={dialogOpen}
        saving={dialogSaving}
        onStay={stayOnPage}
        onLeave={leaveWithoutSaving}
        onSaveAndLeave={saveAndLeave}
      />
      <PageHeader
        title={isNew ? t('newEntitlement') : form.product_name || t('title')}
        action={
          <div className="flex gap-2">
            <Button onClick={() => { void handleSave(); }} disabled={saving}>{saving ? tActions('saving') : tActions('save')}</Button>
            <Button variant="outline" onClick={() => guardNavigate('/licenses')}>{tActions('back')}</Button>
          </div>
        }
      />
      {error && <div className="mb-4 px-4 py-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">{error}</div>}
      <Card className="max-w-2xl">
        <div className="grid gap-4">
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">{t('productName')} *</label>
            <input
              value={form.product_name}
              onChange={(e) => setForm((p) => ({ ...p, product_name: e.target.value }))}
              className={inputCls}
              disabled={!isNew}
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">{t('licenseType')}</label>
              <select value={form.license_type} onChange={(e) => setForm((p) => ({ ...p, license_type: e.target.value }))} className={inputCls}>
                {LICENSE_TYPES.map((type) => <option key={type} value={type}>{t(`types.${type}`)}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">{t('seats')}</label>
              <input type="number" min="0" value={form.seats} onChange={(e) => setForm((p) => ({ ...p, seats: e.target.value }))} className={inputCls} />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">{t('contract')}</label>
            <select value={form.contract_id} onChange={(e) => setForm((p) => ({ ...p, contract_id: e.target.value }))} className={inputCls}>
              <option value="">{t('noContract')}</option>
              {contracts.map((c) => <option key={c.id} value={c.id}>{c.number} · {c.name}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">{t('expiresAt')}</label>
            <UserDateInput value={form.expires_at} onChange={(value) => setForm((p) => ({ ...p, expires_at: value }))} className={`${inputCls} pr-10`} ariaLabel={t('expiresAt')} />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">{t('notes')}</label>
            <textarea value={form.notes} onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))} rows={4} className={`${inputCls} resize-none`} />
          </div>
        </div>
      </Card>
      {!isNew && (
        <Card className="mt-6 max-w-2xl">
          <h3 className="font-semibold text-gray-900 mb-3">{t('assignments')}</h3>
          <div className="flex gap-2 mb-4">
            <select className={inputCls} value={assignAssetId} onChange={(e) => setAssignAssetId(e.target.value)}>
              <option value="">{t('selectAsset')}</option>
              {assetOptions.map((a) => <option key={a.id} value={a.id}>{a.asset_tag} · {a.name}</option>)}
            </select>
            <Button onClick={() => { void assignSeat(); }} disabled={saving}>{t('assign')}</Button>
          </div>
          {assignments.length === 0 ? <p className="text-sm text-gray-500">{t('noAssignments')}</p> : (
            <ul className="divide-y divide-gray-100">
              {assignments.map((row) => (
                <li key={row.id} className="py-2 flex justify-between text-sm">
                  {row.asset_id ? (
                    <Link to={`/assets/${row.asset_id}`} className="text-primary hover:underline">{row.asset_tag || row.asset_name || t('unassignedSeat')}</Link>
                  ) : (
                    <span>{row.user_name || t('unassignedSeat')}</span>
                  )}
                  <button type="button" className="text-xs text-red-600" onClick={() => { void unassignSeat(row.id); }}>
                    {t('unassign')}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-xs text-gray-500">{t('seatUsage', { used: assignments.length, purchased: Number(form.seats) || 0 })}</p>
        </Card>
      )}
    </>
  );
}
