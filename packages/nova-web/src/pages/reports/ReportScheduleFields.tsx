/* SPDX-License-Identifier: AGPL-3.0-only */
import { useTranslations } from 'use-intl';
import type { BuilderState } from './reportBuilderHelpers';

export function ReportScheduleFields({
  state,
  setState,
}: {
  state: BuilderState;
  setState: (updater: (prev: BuilderState) => BuilderState) => void;
}) {
  const t = useTranslations('pages.reports');

  return (
    <div className="md:col-span-2 border-t border-gray-100 pt-3">
      <p className="text-xs font-medium text-gray-500 mb-2">{t('schedule')}</p>
      <label className="flex items-center gap-2 text-sm text-gray-700 mb-2">
        <input
          type="checkbox"
          checked={state.schedule_enabled}
          onChange={(event) => setState((prev) => ({ ...prev, schedule_enabled: event.target.checked }))}
        />
        {t('scheduleEnabled')}
      </label>
      <p className="text-xs text-gray-500 mb-3">{t('scheduleHint')}</p>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">{t('scheduleCron')}</label>
          <input
            value={state.schedule_cron}
            onChange={(event) => setState((prev) => ({ ...prev, schedule_cron: event.target.value }))}
            className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm"
          />
          <p className="text-xs text-gray-400 mt-1">{t('scheduleCronHint')}</p>
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">{t('scheduleFormat')}</label>
          <select
            value={state.schedule_format}
            onChange={(event) => setState((prev) => ({ ...prev, schedule_format: event.target.value === 'pdf' ? 'pdf' : 'csv' }))}
            className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm"
          >
            <option value="csv">CSV</option>
            <option value="pdf">PDF</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">{t('scheduleEmail')}</label>
          <input
            value={state.schedule_email}
            onChange={(event) => setState((prev) => ({ ...prev, schedule_email: event.target.value }))}
            className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm"
          />
          <p className="text-xs text-gray-400 mt-1">{t('scheduleEmailHint')}</p>
        </div>
      </div>
    </div>
  );
}
