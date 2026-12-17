/* SPDX-License-Identifier: AGPL-3.0-only */
import { useTranslations } from 'use-intl';
import type { ThemeSettings } from '../../api/client';
import Card from '../../components/Card';

export function ThemingPreview({
  form,
  logoPreview,
}: {
  form: Partial<ThemeSettings>;
  logoPreview: string;
}) {
  const t = useTranslations('pages.admin.theming');
  const appName = form.app_name || t('defaultAppName');
  const [firstName, ...restName] = appName.split(' ');
  const restJoined = restName.join(' ');

  return (
    <Card>
      <h3 className="font-semibold text-gray-900 mb-4">{t('preview')}</h3>

      <div
        className="rounded-xl overflow-hidden shadow-lg"
        style={{ backgroundColor: form.sidebar_bg || '#0f172a' }}
      >
        <div className="px-4 py-3 border-b" style={{ borderColor: 'rgba(255,255,255,0.1)' }}>
          <div className="flex items-center gap-2">
            {logoPreview && (
              <img src={logoPreview} alt="" className="w-6 h-6 object-contain rounded-sm" />
            )}
            <div>
              <h4 className="text-sm font-bold text-white">
                <span style={{ color: form.primary_color || '#4f46e5' }}>{firstName}</span>
                {restJoined ? ` ${restJoined}` : ''}
              </h4>
              <p className="text-[10px] text-gray-400">{form.app_subtitle || t('defaultSubtitle')}</p>
            </div>
          </div>
        </div>
        <div className="p-2 space-y-0.5">
          <div
            className="px-3 py-2 rounded-md text-xs font-medium text-white"
            style={{ backgroundColor: form.sidebar_active_bg || '#4f46e5' }}
          >
            {t('previewNav.dashboard')}
          </div>
          <div className="px-3 py-2 rounded-md text-xs font-medium text-gray-400">
            {t('previewNav.myTodo')}
          </div>
          <div className="px-3 py-2 rounded-md text-xs font-medium text-gray-400">
            {t('previewNav.incidents')}
          </div>
        </div>
      </div>

      <div className="mt-4">
        <p className="text-xs text-gray-500 mb-2">{t('loginPageBackground')}</p>
        <div
          className="rounded-xl h-24 flex items-center justify-center"
          style={{
            background: `linear-gradient(135deg, ${form.login_bg_from || '#0f172a'}, ${form.login_bg_to || '#1e1b4b'})`,
          }}
        >
          <div className="text-center">
            <p className="text-sm font-bold text-white">
              <span style={{ color: form.primary_color || '#4f46e5' }}>{firstName}</span>
              {restJoined ? ` ${restJoined}` : ''}
            </p>
            <p className="text-[10px] text-gray-400">{form.app_subtitle || t('defaultSubtitle')}</p>
          </div>
        </div>
      </div>

      <div className="mt-4">
        <p className="text-xs text-gray-500 mb-2">{t('buttonPreview')}</p>
        <button
          type="button"
          className="px-4 py-2 text-white rounded-lg text-sm font-medium"
          style={{ backgroundColor: form.primary_color || '#4f46e5' }}
        >
          {t('primaryButton')}
        </button>
      </div>

      <div className="mt-4">
        <p className="text-xs text-gray-500 mb-2">{t('darkModePreview')}</p>
        <div
          className="rounded-xl p-3 border"
          style={{
            backgroundColor: form.dark_content_bg || '#0b1220',
            borderColor: form.dark_border_color || '#475569',
          }}
        >
          <div
            className="rounded-lg p-3 border"
            style={{
              backgroundColor: form.dark_surface_bg || '#1e293b',
              borderColor: form.dark_border_color || '#475569',
            }}
          >
            <p className="text-sm font-semibold" style={{ color: form.dark_text_primary || '#f1f5f9' }}>
              {t('incidentInsights')}
            </p>
            <p className="text-xs mt-1" style={{ color: form.dark_text_muted || '#94a3b8' }}>
              {t('similarIncidents')}
            </p>
            <div
              className="mt-3 rounded-sm px-2 py-1 text-xs"
              style={{
                backgroundColor: form.dark_muted_bg || '#111827',
                color: form.dark_text_primary || '#f1f5f9',
              }}
            >
              {t('exampleInputSurface')}
            </div>
          </div>
        </div>
      </div>
    </Card>
  );
}
