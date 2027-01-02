/* SPDX-License-Identifier: AGPL-3.0-only */
import { useTranslations } from 'use-intl';
import type { FormData } from './dataSourceForm';

interface DataSourceJamfFieldsProps {
  form: FormData;
  setField: (key: keyof FormData, value: string | boolean) => void;
}

export default function DataSourceJamfFields({ form, setField }: DataSourceJamfFieldsProps) {
  const t = useTranslations('pages.admin.dataSources');

  return (
    <>
      <p className="text-xs text-gray-500">{t('jamfHint')}</p>
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">{t('jamfUrl')}</label>
        <input
          type="url"
          value={form.jamf_url}
          onChange={(e) => setField('jamf_url', e.target.value)}
          className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm font-mono focus:ring-2 focus:ring-ring focus:border-ring outline-hidden"
          placeholder="https://example.jamfcloud.com"
        />
      </div>
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">{t('username')}</label>
        <input
          type="text"
          value={form.jamf_username}
          onChange={(e) => setField('jamf_username', e.target.value)}
          className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-ring focus:border-ring outline-hidden"
        />
      </div>
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">{t('password')}</label>
        <input
          type="password"
          value={form.jamf_password}
          onChange={(e) => setField('jamf_password', e.target.value)}
          className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-ring focus:border-ring outline-hidden"
          autoComplete="off"
        />
      </div>
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">{t('jamfClientId')}</label>
        <input
          type="text"
          value={form.jamf_client_id}
          onChange={(e) => setField('jamf_client_id', e.target.value)}
          className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm font-mono focus:ring-2 focus:ring-ring focus:border-ring outline-hidden"
        />
      </div>
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">{t('jamfClientSecret')}</label>
        <input
          type="password"
          value={form.jamf_client_secret}
          onChange={(e) => setField('jamf_client_secret', e.target.value)}
          className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm font-mono focus:ring-2 focus:ring-ring focus:border-ring outline-hidden"
          autoComplete="off"
        />
      </div>
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">{t('jamfClassName')}</label>
        <input
          type="text"
          value={form.jamf_class_name}
          onChange={(e) => setField('jamf_class_name', e.target.value)}
          className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-ring focus:border-ring outline-hidden"
          placeholder="laptop"
        />
      </div>
    </>
  );
}
