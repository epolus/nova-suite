/* SPDX-License-Identifier: AGPL-3.0-only */
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'use-intl';
import { auth as authApi, emailSignatures } from '../api/client';
import { useAuth } from '../context/AuthContext';
import PageHeader from '../components/PageHeader';
import Card from '../components/Card';
import LanguageSwitcher from '../components/LanguageSwitcher';
import { formatDateTime } from '../utils/dateTime';
import MfaSetupQr from '../components/MfaSetupQr';

export default function ProfileSettingsPage() {
  const { user, setTimeFormat, setDateFormat } = useAuth();
  const tProfile = useTranslations('pages.profile');
  const queryClient = useQueryClient();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [signatureBody, setSignatureBody] = useState<string | null>(null);
  const [signatureStatus, setSignatureStatus] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [mfaPassword, setMfaPassword] = useState('');
  const [mfaSecret, setMfaSecret] = useState('');
  const [mfaUrl, setMfaUrl] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);

  const signatureQuery = useQuery({
    queryKey: ['email-signature', 'me'],
    queryFn: () => emailSignatures.me().then((r) => r.signature),
  });
  const mfaQuery = useQuery({
    queryKey: ['auth-mfa'],
    queryFn: () => authApi.mfaStatus(),
  });

  if (!user) return null;

  const nowSample = formatDateTime(new Date());
  const signatureValue = signatureBody ?? signatureQuery.data?.body ?? '';

  const onChangeTime = async (value: '12h' | '24h') => {
    setError('');
    setSaving(true);
    try {
      await setTimeFormat(value);
    } catch (err) {
      setError(err instanceof Error ? err.message : tProfile('updateTimeFormatFailed'));
    } finally {
      setSaving(false);
    }
  };

  const onChangeDate = async (value: 'DD.MM.YYYY' | 'MM/DD/YYYY' | 'YYYY-MM-DD') => {
    setError('');
    setSaving(true);
    try {
      await setDateFormat(value);
    } catch (err) {
      setError(err instanceof Error ? err.message : tProfile('updateDateFormatFailed'));
    } finally {
      setSaving(false);
    }
  };

  const onSaveSignature = async () => {
    setError('');
    setSignatureStatus('');
    setSaving(true);
    try {
      await emailSignatures.saveMe(signatureValue);
      setSignatureBody(null);
      await queryClient.invalidateQueries({ queryKey: ['email-signature', 'me'] });
      setSignatureStatus(tProfile('signatureSaved'));
    } catch (err) {
      setError(err instanceof Error ? err.message : tProfile('updateSignatureFailed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <PageHeader
        title={tProfile('title')}
        description={tProfile('description')}
      />

      <Card className="max-w-2xl">
        <div className="space-y-5">
          {error && (
            <div className="px-4 py-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-sm">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">{tProfile('timeFormat')}</label>
              <select
                value={user.time_format}
                onChange={(e) => onChangeTime(e.target.value === '12h' ? '12h' : '24h')}
                disabled={saving}
                className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white outline-hidden focus:ring-2 focus:ring-ring focus:border-ring"
              >
                <option value="24h">{tProfile('timeFormat24h')}</option>
                <option value="12h">{tProfile('timeFormat12h')}</option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">{tProfile('dateFormat')}</label>
              <select
                value={user.date_format}
                onChange={(e) => onChangeDate((e.target.value as 'DD.MM.YYYY' | 'MM/DD/YYYY' | 'YYYY-MM-DD') || 'YYYY-MM-DD')}
                disabled={saving}
                className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white outline-hidden focus:ring-2 focus:ring-ring focus:border-ring"
              >
                <option value="YYYY-MM-DD">YYYY-MM-DD</option>
                <option value="DD.MM.YYYY">DD.MM.YYYY</option>
                <option value="MM/DD/YYYY">MM/DD/YYYY</option>
              </select>
            </div>
          </div>

          <div className="pt-1">
            <p className="block text-sm font-medium text-gray-700 mb-1">{tProfile('language')}</p>
            <div className="inline-flex items-center rounded-lg border border-gray-200 bg-white px-3 py-2">
              <LanguageSwitcher variant="on-light-header" showLabel={false} />
            </div>
            <p className="mt-1 text-xs text-gray-500">
              {tProfile('languageHint')}
            </p>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1" htmlFor="email-signature">
              {tProfile('emailSignature')}
            </label>
            <textarea
              id="email-signature"
              value={signatureValue}
              onChange={(e) => {
                setSignatureBody(e.target.value);
                setSignatureStatus('');
              }}
              rows={4}
              placeholder={tProfile('emailSignaturePlaceholder')}
              disabled={saving || signatureQuery.isLoading}
              className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white outline-hidden focus:ring-2 focus:ring-ring focus:border-ring resize-y"
            />
            <p className="mt-1 text-xs text-gray-500">{tProfile('emailSignatureHint')}</p>
            <div className="mt-2 flex items-center gap-3">
              <button
                type="button"
                onClick={() => void onSaveSignature()}
                disabled={saving}
                className="px-3 py-1.5 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:bg-primary/90 disabled:opacity-50"
              >
                {tProfile('saveSignature')}
              </button>
              {signatureStatus && <span className="text-xs text-green-700">{signatureStatus}</span>}
            </div>
          </div>

          <div className="pt-2 border-t border-gray-100 space-y-3">
            <p className="text-sm font-medium text-gray-700">{tProfile('mfaTitle')}</p>
            <p className="text-xs text-gray-500">{tProfile('mfaHelp')}</p>
            {mfaQuery.isLoading ? null : mfaQuery.data?.enabled ? (
              <>
                <p className="text-sm text-green-700">{tProfile('mfaEnabled')}</p>
                <input
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm"
                  placeholder={tProfile('mfaCode')}
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)}
                />
                <input
                  type="password"
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm"
                  placeholder={tProfile('mfaPassword')}
                  value={mfaPassword}
                  onChange={(e) => setMfaPassword(e.target.value)}
                />
                <button
                  type="button"
                  disabled={saving || mfaQuery.data.required}
                  onClick={() => {
                    setSaving(true);
                    setError('');
                    void authApi.disableMfa(mfaCode, mfaPassword)
                      .then(() => mfaQuery.refetch())
                      .catch((err: unknown) => setError(err instanceof Error ? err.message : tProfile('mfaDisableFailed')))
                      .finally(() => setSaving(false));
                  }}
                  className="px-3 py-1.5 border rounded-lg text-sm disabled:opacity-50"
                >
                  {tProfile('mfaDisable')}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    setSaving(true);
                    setError('');
                    void authApi.setupMfa()
                      .then((enrollment) => {
                        setMfaSecret(enrollment.secret);
                        setMfaUrl(enrollment.otpauthUrl);
                      })
                      .catch((err: unknown) => setError(err instanceof Error ? err.message : tProfile('mfaSetupFailed')))
                      .finally(() => setSaving(false));
                  }}
                  className="px-3 py-1.5 bg-primary text-primary-foreground rounded-lg text-sm"
                >
                  {tProfile('mfaSetup')}
                </button>
                {mfaSecret && (
                  <div className="space-y-3">
                    <p className="text-xs text-gray-500">{tProfile('mfaSetupHelp')}</p>
                    {mfaUrl && <MfaSetupQr otpauthUrl={mfaUrl} alt={tProfile('mfaQrAlt')} />}
                    <p className="font-mono text-xs break-all bg-gray-50 border rounded-lg p-2" aria-label={tProfile('mfaSecretLabel')}>
                      {mfaSecret}
                    </p>
                    <input
                      className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm"
                      placeholder={tProfile('mfaCode')}
                      value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value)}
                    />
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => {
                        setSaving(true);
                        setError('');
                        void authApi.enableMfa(mfaCode)
                          .then((res) => {
                            setRecoveryCodes(res.recovery_codes);
                            setMfaSecret('');
                            return mfaQuery.refetch();
                          })
                          .catch((err: unknown) => setError(err instanceof Error ? err.message : tProfile('mfaEnableFailed')))
                          .finally(() => setSaving(false));
                      }}
                      className="px-3 py-1.5 bg-primary text-primary-foreground rounded-lg text-sm"
                    >
                      {tProfile('mfaEnable')}
                    </button>
                  </div>
                )}
              </>
            )}
            {recoveryCodes && (
              <ul className="font-mono text-xs bg-gray-50 border rounded-lg p-2 space-y-1">
                {recoveryCodes.map((code) => <li key={code}>{code}</li>)}
              </ul>
            )}
          </div>

          <div className="rounded-lg bg-gray-50 border border-gray-100 px-3 py-2">
            <p className="text-xs text-gray-500">{tProfile('preview')}</p>
            <p className="text-sm font-medium text-gray-900">{nowSample}</p>
          </div>
        </div>
      </Card>
    </>
  );
}
