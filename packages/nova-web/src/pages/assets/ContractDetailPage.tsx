/* SPDX-License-Identifier: AGPL-3.0-only */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useTranslations } from 'use-intl';
import { itam } from '@/api/client';
import type { Supplier } from '@/api/client';
import PageHeader from '@/components/PageHeader';
import Card from '@/components/Card';
import Badge from '@/components/Badge';
import Spinner from '@/components/Spinner';
import UnsavedChangesDialog from '@/components/ui/UnsavedChangesDialog';
import { Button } from '@/components/ui/button';
import UserDateInput from '@/components/UserDateInput';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';
import { useStatusLabel } from '@/i18n/hooks';

const CONTRACT_TYPES = ['purchase', 'lease', 'support', 'maintenance', 'subscription', 'other'] as const;
const CONTRACT_STATUSES = ['draft', 'active', 'expired', 'cancelled'] as const;

interface ContractForm {
  supplier_id: string;
  number: string;
  name: string;
  contract_type: string;
  status: string;
  start_date: string;
  end_date: string;
  cost: string;
  currency: string;
  notes: string;
}

const EMPTY_FORM: ContractForm = {
  supplier_id: '',
  number: '',
  name: '',
  contract_type: 'support',
  status: 'active',
  start_date: '',
  end_date: '',
  cost: '',
  currency: 'USD',
  notes: '',
};

function dateInput(value: string | null | undefined): string {
  if (!value) return '';
  return String(value).slice(0, 10);
}

export default function ContractDetailPage() {
  const { id } = useParams<{ id: string }>();
  const isNew = !id;
  const navigate = useNavigate();
  const t = useTranslations('pages.contracts');
  const tActions = useTranslations('common.actions');
  const statusLabel = useStatusLabel();

  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState(EMPTY_FORM);
  const [baseline, setBaseline] = useState(EMPTY_FORM);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [linkedAssets, setLinkedAssets] = useState<Array<{ id: string; asset_tag: string; name: string; status: string }>>([]);

  useEffect(() => {
    let cancelled = false;
    itam.suppliers()
      .then((res) => { if (!cancelled) setSuppliers(res.suppliers); })
      .catch(() => { if (!cancelled) setSuppliers([]); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (isNew || !id) return;
    let cancelled = false;
    itam.contract(id)
      .then((row) => {
        if (cancelled) return;
        const next: ContractForm = {
          supplier_id: row.supplier_id,
          number: row.number,
          name: row.name,
          contract_type: row.contract_type,
          status: row.status,
          start_date: dateInput(row.start_date),
          end_date: dateInput(row.end_date),
          cost: row.cost == null ? '' : String(row.cost),
          currency: row.currency || 'USD',
          notes: row.notes || '',
        };
        setForm(next);
        setBaseline(next);
        setLinkedAssets(row.assets || []);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : t('loadFailed'));
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [id, isNew, t]);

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
    if (!form.supplier_id || !form.number.trim() || !form.name.trim()) {
      setError(t('requiredFields'));
      return false;
    }
    const costText = form.cost.trim();
    const cost = costText === '' ? null : Number(costText);
    if (cost != null && !Number.isFinite(cost)) {
      setError(t('invalidCost'));
      return false;
    }
    setSaving(true);
    setError('');
    try {
      const payload = {
        supplier_id: form.supplier_id,
        number: form.number.trim(),
        name: form.name.trim(),
        contract_type: form.contract_type,
        status: form.status,
        start_date: form.start_date || null,
        end_date: form.end_date || null,
        cost,
        currency: form.currency.trim() || 'USD',
        notes: form.notes.trim() || null,
      };
      if (isNew) {
        const created = await itam.createContract(payload);
        allowNextNavigation();
        navigate(`/contracts/${created.id}`);
      } else if (id) {
        await itam.updateContract(id, payload);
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
        title={isNew ? t('newContract') : form.name || t('title')}
        action={
          <div className="flex gap-2">
            <Button onClick={() => { void handleSave(); }} disabled={saving}>{saving ? tActions('saving') : tActions('save')}</Button>
            <Button variant="outline" onClick={() => guardNavigate('/contracts')}>{tActions('back')}</Button>
          </div>
        }
      />
      {error && <div className="mb-4 px-4 py-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">{error}</div>}
      <Card className="max-w-2xl">
        <div className="grid gap-4">
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">{t('supplier')} *</label>
            <select value={form.supplier_id} onChange={(e) => setForm((p) => ({ ...p, supplier_id: e.target.value }))} className={inputCls}>
              <option value="">{t('selectSupplier')}</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">{t('contractNumber')} *</label>
              <input value={form.number} onChange={(e) => setForm((p) => ({ ...p, number: e.target.value }))} className={inputCls} />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">{t('contractName')} *</label>
              <input value={form.name} onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))} className={inputCls} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">{t('contractType')}</label>
              <select value={form.contract_type} onChange={(e) => setForm((p) => ({ ...p, contract_type: e.target.value }))} className={inputCls}>
                {CONTRACT_TYPES.map((type) => <option key={type} value={type}>{t(`types.${type}`)}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">{t('status')}</label>
              <select value={form.status} onChange={(e) => setForm((p) => ({ ...p, status: e.target.value }))} className={inputCls}>
                {CONTRACT_STATUSES.map((status) => <option key={status} value={status}>{statusLabel(status)}</option>)}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">{t('startDate')}</label>
              <UserDateInput value={form.start_date} onChange={(value) => setForm((p) => ({ ...p, start_date: value }))} className={`${inputCls} pr-10`} ariaLabel={t('startDate')} />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">{t('endDate')}</label>
              <UserDateInput value={form.end_date} onChange={(value) => setForm((p) => ({ ...p, end_date: value }))} className={`${inputCls} pr-10`} ariaLabel={t('endDate')} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">{t('cost')}</label>
              <input type="number" step="0.01" value={form.cost} onChange={(e) => setForm((p) => ({ ...p, cost: e.target.value }))} className={inputCls} />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">{t('currency')}</label>
              <input value={form.currency} maxLength={8} onChange={(e) => setForm((p) => ({ ...p, currency: e.target.value }))} className={inputCls} />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">{t('notes')}</label>
            <textarea value={form.notes} onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))} rows={4} className={`${inputCls} resize-none`} />
          </div>
        </div>
      </Card>
      {!isNew && (
        <Card className="mt-6 max-w-2xl">
          <h3 className="font-semibold text-gray-900 mb-3">{t('linkedAssets')}</h3>
          {linkedAssets.length === 0 ? <p className="text-sm text-gray-500">{t('noLinkedAssets')}</p> : (
            <ul className="divide-y divide-gray-100">
              {linkedAssets.map((asset) => (
                <li key={asset.id} className="py-2 flex items-center justify-between text-sm">
                  <Link to={`/assets/${asset.id}`} className="text-primary hover:underline">{asset.asset_tag} · {asset.name}</Link>
                  <Badge value={asset.status} />
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </>
  );
}
