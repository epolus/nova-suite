/* SPDX-License-Identifier: AGPL-3.0-only */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useTranslations } from 'use-intl';
import { itam } from '@/api/client';
import PageHeader from '@/components/PageHeader';
import Card from '@/components/Card';
import Badge from '@/components/Badge';
import Spinner from '@/components/Spinner';
import UnsavedChangesDialog from '@/components/ui/UnsavedChangesDialog';
import { Button } from '@/components/ui/button';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';
import { formatDate } from '@/utils/dateTime';

interface SupplierForm {
  name: string;
  contact_email: string;
  phone: string;
  website: string;
  notes: string;
  is_active: boolean;
}

const EMPTY_FORM: SupplierForm = {
  name: '',
  contact_email: '',
  phone: '',
  website: '',
  notes: '',
  is_active: true,
};

export default function SupplierDetailPage() {
  const { id } = useParams<{ id: string }>();
  const isNew = !id;
  const navigate = useNavigate();
  const t = useTranslations('pages.contracts');
  const tActions = useTranslations('common.actions');

  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState(EMPTY_FORM);
  const [baseline, setBaseline] = useState(EMPTY_FORM);
  const [contracts, setContracts] = useState<Array<{ id: string; number: string; name: string; status: string; end_date: string | null }>>([]);

  useEffect(() => {
    if (isNew || !id) return;
    let cancelled = false;
    itam.supplier(id)
      .then((row) => {
        if (cancelled) return;
        const next: SupplierForm = {
          name: row.name,
          contact_email: row.contact_email || '',
          phone: row.phone || '',
          website: row.website || '',
          notes: row.notes || '',
          is_active: row.is_active,
        };
        setForm(next);
        setBaseline(next);
        setContracts(row.contracts || []);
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
    if (!form.name.trim()) {
      setError(t('supplierRequired'));
      return false;
    }
    setSaving(true);
    setError('');
    try {
      const payload = {
        name: form.name.trim(),
        contact_email: form.contact_email.trim() || null,
        phone: form.phone.trim() || null,
        website: form.website.trim() || null,
        notes: form.notes.trim() || null,
        is_active: form.is_active,
      };
      if (isNew) {
        const created = await itam.createSupplier(payload);
        allowNextNavigation();
        navigate(`/suppliers/${created.id}`);
      } else if (id) {
        await itam.updateSupplier(id, payload);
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
        title={isNew ? t('newSupplier') : form.name || t('suppliers')}
        action={
          <div className="flex gap-2">
            <Button onClick={() => { void handleSave(); }} disabled={saving}>{saving ? tActions('saving') : tActions('save')}</Button>
            <Button variant="outline" onClick={() => guardNavigate('/contracts?tab=suppliers')}>{tActions('back')}</Button>
          </div>
        }
      />
      {error && <div className="mb-4 px-4 py-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">{error}</div>}
      <Card className="max-w-2xl">
        <div className="grid gap-4">
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">{t('supplierName')} *</label>
            <input value={form.name} onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))} className={inputCls} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">{t('contactEmail')}</label>
              <input value={form.contact_email} onChange={(e) => setForm((p) => ({ ...p, contact_email: e.target.value }))} className={inputCls} />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">{t('phone')}</label>
              <input value={form.phone} onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))} className={inputCls} />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">{t('website')}</label>
            <input value={form.website} onChange={(e) => setForm((p) => ({ ...p, website: e.target.value }))} className={inputCls} />
          </div>
          <label className="flex items-center gap-2 text-sm text-gray-700">
            <input type="checkbox" checked={form.is_active} onChange={(e) => setForm((p) => ({ ...p, is_active: e.target.checked }))} />
            {t('activeSupplier')}
          </label>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">{t('notes')}</label>
            <textarea value={form.notes} onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))} rows={4} className={`${inputCls} resize-none`} />
          </div>
        </div>
      </Card>
      {!isNew && (
        <Card className="mt-6 max-w-2xl">
          <h3 className="font-semibold text-gray-900 mb-3">{t('contracts')}</h3>
          {contracts.length === 0 ? <p className="text-sm text-gray-500">{t('emptyContracts')}</p> : (
            <ul className="divide-y divide-gray-100">
              {contracts.map((contract) => (
                <li key={contract.id} className="py-2 flex items-center justify-between gap-2 text-sm">
                  <Link to={`/contracts/${contract.id}`} className="text-primary hover:underline">{contract.number} · {contract.name}</Link>
                  <div className="flex items-center gap-2">
                    <Badge value={contract.status} />
                    <span className="text-gray-500">{contract.end_date ? formatDate(contract.end_date) : t('noEndDate')}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </>
  );
}
