/* SPDX-License-Identifier: AGPL-3.0-only */
import { useEffect, useState } from 'react';
import { useTranslations } from 'use-intl';
import { auth as authApi, type LdapAdminConfig } from '../../api/client';
import PageHeader from '../../components/PageHeader';
import Card from '../../components/Card';
import Spinner from '../../components/Spinner';

const EMPTY: LdapAdminConfig = {
  enabled: false,
  url: '',
  startTls: false,
  bindDn: '',
  bindPasswordSet: false,
  baseDn: '',
  userFilter: '(|(mail={{email}})(userPrincipalName={{email}})(sAMAccountName={{username}}))',
  emailAttribute: 'mail',
  firstNameAttribute: 'givenName',
  lastNameAttribute: 'sn',
  displayNameAttribute: 'displayName',
  autoProvision: true,
  defaultRole: 'user',
  tlsRejectUnauthorized: true,
};

export default function LdapSettingsPage() {
  const t = useTranslations('pages.admin.ldapSettings');
  const tActions = useTranslations('common.actions');
  const [form, setForm] = useState<LdapAdminConfig>(EMPTY);
  const [bindPassword, setBindPassword] = useState('');
  const [mfaRequired, setMfaRequired] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    authApi.ldapSettings()
      .then((res) => {
        setForm({ ...EMPTY, ...res.ldap });
        setMfaRequired(res.mfa_required);
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : t('loadFailed')))
      .finally(() => setLoading(false));
  }, [t]);

  const payload = () => ({
    ...form,
    bindPassword: bindPassword || undefined,
    mfaRequired,
  });

  const save = async () => {
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const res = await authApi.saveLdapSettings(payload());
      setForm({ ...EMPTY, ...res.ldap });
      setMfaRequired(res.mfa_required);
      setBindPassword('');
      setMessage(t('saved'));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const test = async () => {
    setError('');
    setMessage('');
    try {
      const res = await authApi.testLdap(payload());
      setMessage(t('testOk', { count: res.sampleCount }));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('testFailed'));
    }
  };

  const sync = async () => {
    setError('');
    setMessage('');
    try {
      const res = await authApi.syncLdap();
      setMessage(t('syncOk', { found: res.found, upserted: res.upserted }));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('syncFailed'));
    }
  };

  if (loading) return <Spinner />;

  const field = (key: keyof LdapAdminConfig, label: string, type: 'text' | 'checkbox' = 'text') => (
    <label className="block">
      {type === 'checkbox' ? (
        <span className="flex items-center gap-2 text-sm text-gray-800">
          <input
            type="checkbox"
            checked={Boolean(form[key])}
            onChange={(e) => setForm((prev) => ({ ...prev, [key]: e.target.checked }))}
          />
          {label}
        </span>
      ) : (
        <>
          <span className="block text-sm font-medium text-gray-700 mb-1">{label}</span>
          <input
            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
            value={String(form[key] ?? '')}
            onChange={(e) => setForm((prev) => ({ ...prev, [key]: e.target.value }))}
          />
        </>
      )}
    </label>
  );

  return (
    <>
      <PageHeader title={t('title')} description={t('description')} />
      <Card>
        <div className="space-y-4 max-w-2xl">
          {error && <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-sm">{error}</div>}
          {message && <div className="p-3 bg-green-50 border border-green-200 text-green-700 rounded-lg text-sm">{message}</div>}
          {field('enabled', t('enabled'), 'checkbox')}
          {field('url', t('url'))}
          {field('startTls', t('startTls'), 'checkbox')}
          {field('bindDn', t('bindDn'))}
          <label className="block">
            <span className="block text-sm font-medium text-gray-700 mb-1">{t('bindPassword')}</span>
            <input
              type="password"
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
              value={bindPassword}
              placeholder={form.bindPasswordSet ? t('passwordUnchanged') : ''}
              onChange={(e) => setBindPassword(e.target.value)}
            />
          </label>
          {field('baseDn', t('baseDn'))}
          {field('userFilter', t('userFilter'))}
          {field('autoProvision', t('autoProvision'), 'checkbox')}
          {field('defaultRole', t('defaultRole'))}
          {field('tlsRejectUnauthorized', t('tlsRejectUnauthorized'), 'checkbox')}
          <label className="flex items-center gap-2 text-sm text-gray-800">
            <input type="checkbox" checked={mfaRequired} onChange={(e) => setMfaRequired(e.target.checked)} />
            {t('mfaRequired')}
          </label>
          <p className="text-xs text-gray-500">{t('privateHostHelp')}</p>
          <div className="flex flex-wrap gap-3 pt-2">
            <button type="button" onClick={() => void save()} disabled={saving} className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium disabled:opacity-50">
              {saving ? tActions('saving') : tActions('save')}
            </button>
            <button type="button" onClick={() => void test()} className="px-4 py-2 rounded-lg border text-sm">{t('test')}</button>
            <button type="button" onClick={() => void sync()} className="px-4 py-2 rounded-lg border text-sm">{t('sync')}</button>
          </div>
        </div>
      </Card>
    </>
  );
}
