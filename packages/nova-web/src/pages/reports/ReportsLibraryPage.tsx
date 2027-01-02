/* SPDX-License-Identifier: AGPL-3.0-only */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useTranslations } from 'use-intl';
import PageHeader from '../../components/PageHeader';
import Card from '../../components/Card';
import Spinner from '../../components/Spinner';
import { Button } from '@/components/ui/button';
import { reports, type ReportDefinitionSummary, type ReportExport } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { hasReportingCreateRole, hasReportingViewRole } from '../../utils/roles';
import { formatDateTime } from '../../utils/dateTime';
import { SlaAttainmentCard, type SlaAttainment } from './SlaAttainmentCard';

function NewReportCard({ onCreate, creating }: { onCreate: (name: string) => Promise<void>; creating: boolean }) {
  const t = useTranslations('pages.reports');
  const tActions = useTranslations('common.actions');

  const [name, setName] = useState('');

  return (
    <Card>
      <h3 className="text-sm font-semibold text-gray-900">{t('createReport')}</h3>
      <p className="text-xs text-gray-500 mt-1">{t('createReportHint')}</p>
      <div className="mt-3 flex gap-2">
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder={t('reportNamePlaceholder')}
          className="flex-1 px-3 py-2 border border-gray-200 rounded-lg text-sm outline-hidden focus:ring-1 focus:ring-ring focus:border-ring"
        />
        <Button
          type="button"
          disabled={!name.trim() || creating}
          onClick={() => {
            const trimmed = name.trim();
            if (!trimmed) return;
            void onCreate(trimmed).then(() => setName(''));
          }}
        >
          {creating ? t('creating') : tActions('create')}
        </Button>
      </div>
    </Card>
  );
}

export default function ReportsLibraryPage() {
  const t = useTranslations('pages.reports');
  const tActions = useTranslations('common.actions');
  const navigate = useNavigate();
  const { user } = useAuth();
  const [items, setItems] = useState<ReportDefinitionSummary[]>([]);
  const [exports, setExports] = useState<ReportExport[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [busyDeleteId, setBusyDeleteId] = useState<string | null>(null);
  const [sla, setSla] = useState<SlaAttainment | null>(null);

  const canView = hasReportingViewRole(user?.roles);
  const canCreate = hasReportingCreateRole(user?.roles);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [res, kpis, exportRes] = await Promise.all([
        reports.listDefinitions(),
        reports.kpis(),
        reports.listExports(),
      ]);
      setItems(res.reports);
      setSla(kpis.incidents);
      setExports(exportRes.exports);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  const [prevCanView, setPrevCanView] = useState(canView);
  if (canView !== prevCanView) {
    setPrevCanView(canView);
    setLoading(canView);
    if (!canView) setError(null);
  }

  useEffect(() => {
    if (!canView) return;
    let cancelled = false;
    Promise.all([
      reports.listDefinitions(),
      reports.kpis(),
      reports.listExports(),
    ])
      .then(([res, kpis, exportRes]) => {
        if (!cancelled) {
          setItems(res.reports);
          setSla(kpis.incidents);
          setExports(exportRes.exports);
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : t('loadFailed'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [canView, t]);

  const privateCount = useMemo(() => items.filter((item) => !item.is_shared).length, [items]);

  const createReport = async (name: string) => {
    if (!canCreate) return;
    setCreating(true);
    try {
      const res = await reports.createDefinition({
        name,
        components: [],
        layout: { order: [] },
        is_shared: false,
        allowed_roles: [],
      });
      navigate(`/reports/${res.report.id}/builder`);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('createFailed'));
    } finally {
      setCreating(false);
    }
  };

  const deleteReport = async (id: string) => {
    setBusyDeleteId(id);
    try {
      await reports.deleteDefinition(id);
      setItems((prev) => prev.filter((item) => item.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('deleteFailed'));
    } finally {
      setBusyDeleteId(null);
    }
  };

  if (!canView) {
    return (
      <>
        <PageHeader title={t('title')} description={t('workspaceDescription')} />
        <Card>
          <p className="text-sm text-gray-600">{t('noPermissionView')}</p>
        </Card>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title={t('title')}
        description={t('sharedPrivateCounts', { shared: items.length - privateCount, private: privateCount })}
        action={
          <Button type="button" variant="outline" onClick={() => void load()}>
            {tActions('refresh')}
          </Button>
        }
      />

      {error && (
        <Card className="mb-4">
          <p className="text-sm text-red-600">{error}</p>
        </Card>
      )}

      {sla && <SlaAttainmentCard sla={sla} />}

      {canCreate && <NewReportCard onCreate={createReport} creating={creating} />}

      {loading ? (
        <Spinner />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mt-4">
          {items.map((item) => (
            <Card key={item.id}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-gray-900 truncate">{item.name}</h3>
                  <p className="text-xs text-gray-500 mt-1">{item.description || t('noDescription')}</p>
                  <p className="text-xs text-gray-400 mt-2">
                    {t('updatedVersion', { date: formatDateTime(item.updated_at), version: item.version })}
                  </p>
                  <p className="text-xs mt-1 text-gray-500">
                    {item.is_shared
                      ? item.allowed_roles.length
                        ? t('sharedRoles', { roles: item.allowed_roles.join(', ') })
                        : t('sharedAllRoles')
                      : t('private')}
                  </p>
                  {item.schedule_enabled && (
                    <p className="text-xs mt-1 text-gray-500">{t('scheduledBadge', { cron: item.schedule_cron || '' })}</p>
                  )}
                </div>
                <div className="shrink-0 flex gap-2">
                  <Button variant="outline" size="sm" asChild>
                    <Link to={`/reports/${item.id}`}>{tActions('view')}</Link>
                  </Button>
                  {item.can_edit && (
                    <Button size="sm" asChild>
                      <Link to={`/reports/${item.id}/builder`}>{tActions('edit')}</Link>
                    </Button>
                  )}
                </div>
              </div>
              {item.can_edit && (
                <div className="mt-3 pt-3 border-t border-gray-100 flex justify-end">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="text-red-600 hover:bg-red-50 hover:text-red-700"
                    onClick={() => void deleteReport(item.id)}
                    disabled={busyDeleteId === item.id}
                  >
                    {busyDeleteId === item.id ? t('deleting') : tActions('delete')}
                  </Button>
                </div>
              )}
            </Card>
          ))}
          {items.length === 0 && (
            <Card>
              <p className="text-sm text-gray-500">{t('emptyLibrary')}</p>
            </Card>
          )}
        </div>
      )}

      {!loading && (
        <Card className="mt-4">
          <h3 className="text-sm font-semibold text-gray-900">{t('exports')}</h3>
          {exports.length === 0 ? (
            <p className="text-sm text-gray-500 mt-2">{t('emptyExports')}</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {exports.slice(0, 12).map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-3 text-sm">
                  <div className="min-w-0">
                    <p className="truncate text-gray-800">{item.filename || item.report_key}</p>
                    <p className="text-xs text-gray-500">{formatDateTime(item.generated_at)} · {item.format || 'json'}</p>
                  </div>
                  <div className="flex gap-2 shrink-0">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void reports.downloadExport(item.id, 'csv', item.filename?.replace(/\.(json|csv|pdf)$/i, '.csv') || 'report.csv').catch((err) => setError(err instanceof Error ? err.message : t('downloadFailed')))}
                    >
                      {t('downloadCsv')}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void reports.downloadExport(item.id, 'pdf', item.filename?.replace(/\.(json|csv|pdf)$/i, '.pdf') || 'report.pdf').catch((err) => setError(err instanceof Error ? err.message : t('downloadFailed')))}
                    >
                      {t('downloadPdf')}
                    </Button>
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
