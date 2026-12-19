/* SPDX-License-Identifier: AGPL-3.0-only */
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { incidents as incidentsApi } from '../../api/client';
import type { Incident } from '../../api/client';
import { useIncidentsList } from '@/hooks/queries';
import MajorIncidentBanner from '../../components/MajorIncidentBanner';
import PageHeader from '../../components/PageHeader';
import Spinner from '../../components/Spinner';
import SearchBar from '../../components/SearchBar';
import DataTable from '../../components/DataTable';
import { Button } from '../../components/ui/button';
import { useListParams } from '../../hooks/useListParams';
import { useResettingState } from '../../hooks/useSyncedState';
import { useCsvExport } from '@/hooks/useCsvExport';
import FilterPresetsBar from '@/components/FilterPresetsBar';
import { useAuth } from '../../context/AuthContext';
import { isAgentRole } from '../../utils/roles';
import { buildColumns, type IncidentListLabels } from './incidentColumns';
import {
  createIncidentListParams,
  INCIDENT_CSV_HEADERS,
  INCIDENT_STATUS_OPTIONS,
  PRESETS_KEY,
  DEFAULT_COLS,
} from './incidentListParams';
import IncidentBulkBar from './IncidentBulkBar';
import { useFieldLabel, usePriorityLabel, useStatusLabel } from '@/i18n/hooks';
import { type SlaClockState } from '@/utils/slaDisplay';
import { useTranslations } from 'use-intl';

const SLA_FILTERS: SlaClockState[] = ['breached', 'at_risk', 'on_track', 'paused', 'none'];

export default function IncidentsPage() {
  const tIncidents = useTranslations('pages.incidents');
  const tList = useTranslations('common.list');
  const fieldLabel = useFieldLabel();
  const priorityLabel = usePriorityLabel();
  const statusLabel = useStatusLabel();
  const tTable = useTranslations('common.table');
  const tSla = useTranslations('common.sla');
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const listLabels = useMemo<IncidentListLabels>(
    () => ({
      field: fieldLabel,
      priority: priorityLabel,
      emDash: tTable('emDash'),
      sla: {
        breached: tSla('breached'),
        at_risk: tSla('atRisk'),
        on_track: tSla('onTrack'),
        paused: tSla('paused'),
        none: tSla('none'),
      },
      slaOverdue: (duration) => tSla('overdue', { duration }),
      slaLeft: (duration) => tSla('left', { duration }),
      channel: tIncidents('openedVia'),
      company: tIncidents('company'),
    }),
    [fieldLabel, priorityLabel, tTable, tSla, tIncidents],
  );
  const { user } = useAuth();
  const isEss = !isAgentRole(user?.roles);

  const { params, setSearch, setSort, setCols, setPage, setFilter, setColumnFilter, update } = useListParams({
    defaultCols: DEFAULT_COLS,
    filterKeys: ['status', 'assigned_to_me', 'sla_breached', 'sla_state', 'unassigned', 'stale', 'aging', 'opened_via', 'company_id'],
    storageKey: 'incidents',
  });

  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { exporting, exportCsv } = useCsvExport('incidents');

  const rawStatusFilter = params.filters.status || '';
  const statusFilter = rawStatusFilter || 'active';
  const assignedToMeFilter = params.filters.assigned_to_me === 'true';
  const unassignedFilter = params.filters.unassigned === 'true';
  const staleFilter = params.filters.stale === 'true';
  const agingFilter = params.filters.aging === 'true';
  const openedViaFilter = params.filters.opened_via || '';
  const companyFilter = params.filters.company_id || '';
  const [companies, setCompanies] = useState<Array<{ id: string; name: string }>>([]);
  useEffect(() => {
    if (isEss) return;
    incidentsApi.companies().then((res) => setCompanies(res.companies)).catch(() => setCompanies([]));
  }, [isEss]);
  const slaBreachedFilter = params.filters.sla_breached === 'true';
  const slaState = params.filters.sla_state || (slaBreachedFilter ? 'breached' : '');
  const apiParams = useMemo(
    () =>
      createIncidentListParams({
        statusFilter,
        assignedToMe: assignedToMeFilter,
        unassigned: unassignedFilter,
        stale: staleFilter,
        aging: agingFilter,
        openedVia: openedViaFilter,
        companyId: companyFilter,
        slaBreached: slaBreachedFilter,
        slaState,
        search: params.search,
        sort: params.sort,
        dir: params.dir,
        columnFilters: params.columnFilters,
      }),
    [
      statusFilter,
      assignedToMeFilter,
      unassignedFilter,
      staleFilter,
      agingFilter,
      openedViaFilter,
      companyFilter,
      slaBreachedFilter,
      slaState,
      params.search,
      params.sort,
      params.dir,
      params.columnFilters,
    ],
  );

  const { data: listResult, isLoading: loading, isFetching } = useIncidentsList(apiParams, params.page);
  const data: Incident[] = listResult?.incidents ?? [];
  const pagination = listResult?.pagination ?? null;
  const selectionKey = `${params.page}|${isFetching}|${JSON.stringify(apiParams)}`;
  const [selectedIds, setSelectedIds] = useResettingState<string[]>([], selectionKey);

  useEffect(() => {
    // Dashboard SLA card should not inherit stale priority column filter state.
    if (!slaBreachedFilter) return;
    const hasPriorityColumnFilter = !!params.columnFilters.priority;
    const hasRawPriorityFilter = searchParams.has('priority');
    if (!hasPriorityColumnFilter && !hasRawPriorityFilter) return;

    if (hasPriorityColumnFilter) {
      const nextFilters = { ...params.columnFilters };
      delete nextFilters.priority;
      update({ columnFilters: nextFilters, page: 1 });
    }

    if (hasRawPriorityFilter) {
      const next = new URLSearchParams(searchParams);
      next.delete('priority');
      setSearchParams(next, { replace: true });
    }
  }, [slaBreachedFilter, params.columnFilters, searchParams, setSearchParams, update]);

  const hasActiveFilter = !!params.search || statusFilter !== 'active' || !!slaState || Object.values(params.columnFilters).some(Boolean);

  const columns = useMemo(() => buildColumns(apiParams, listLabels, now), [apiParams, listLabels, now]);

  return (
    <>
      {!isEss && <MajorIncidentBanner />}
      <PageHeader
        title={tIncidents('title')}
        description={tIncidents('description')}
        action={
          <Button asChild>
            <Link to="/incidents/new">+ {tIncidents('newIncident')}</Link>
          </Button>
        }
      />

      {!isEss && (
        <FilterPresetsBar
          storageKey={PRESETS_KEY}
          current={{ search: params.search, status: rawStatusFilter, columnFilters: params.columnFilters }}
          hasActiveFilter={hasActiveFilter}
          onApply={(preset) => update({ search: preset.search, filters: { status: preset.status }, columnFilters: preset.columnFilters, page: 1 })}
        />
      )}

      {/* Search + Status filters */}
      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <div className="w-full sm:w-80">
          <SearchBar
            value={params.search}
            onChange={setSearch}
            placeholder={tIncidents('searchPlaceholder')}
          />
        </div>
        <div className="flex gap-2 flex-wrap items-center">
          {INCIDENT_STATUS_OPTIONS.map((s) => (
            <button
              key={s}
              onClick={() => setFilter('status', s === 'active' ? '' : s)}
              className={`inline-flex h-control-compact items-center rounded-full px-3 text-xs font-medium capitalize transition-colors ${
                statusFilter === s
                  ? 'bg-primary text-primary-foreground'
                  : 'border border-border bg-card text-muted-foreground hover:bg-muted'
              }`}
            >
              {statusLabel(s)}
            </button>
          ))}
          {SLA_FILTERS.map((state) => (
            <button
              key={state}
              type="button"
              onClick={() => {
                const next = slaState === state ? '' : state;
                update({
                  filters: { ...params.filters, sla_state: next, sla_breached: '' },
                  page: 1,
                });
              }}
              className={`inline-flex h-control-compact items-center rounded-full px-3 text-xs font-medium transition-colors ${
                slaState === state
                  ? 'bg-primary text-primary-foreground'
                  : 'border border-border bg-card text-muted-foreground hover:bg-muted'
              }`}
            >
              {tSla(state === 'at_risk' ? 'atRisk' : state === 'on_track' ? 'onTrack' : state)}
            </button>
          ))}
          <Button
            size="sm"
            variant="outline"
            disabled={exporting}
            onClick={() => exportCsv(INCIDENT_CSV_HEADERS, selectedIds, data, (page) =>
              incidentsApi.list(apiParams, page, 100).then((r) => ({ rows: r.incidents, pages: r.pagination.pages })),
            )}
          >
            {exporting ? tList('exporting') : tList('exportCsv')}
          </Button>
          {(['phone', 'walk_in', 'email', 'ess', 'chat', 'monitoring', 'catalog', 'api', 'import'] as const).map((channel) => (
            <button
              key={channel}
              type="button"
              onClick={() => setFilter('opened_via', openedViaFilter === channel ? '' : channel)}
              className={`inline-flex h-control-compact items-center rounded-full px-3 text-xs font-medium transition-colors ${
                openedViaFilter === channel
                  ? 'bg-primary text-primary-foreground'
                  : 'border border-border bg-card text-muted-foreground hover:bg-muted'
              }`}
            >
              {tIncidents(`channels.${channel === 'walk_in' ? 'walkIn' : channel}`)}
            </button>
          ))}
          {!isEss && companies.length > 0 && (
            <select
              className="h-control-compact rounded-full border border-border bg-card px-3 text-xs"
              value={companyFilter}
              onChange={(e) => setFilter('company_id', e.target.value)}
            >
              <option value="">{tIncidents('allCompanies')}</option>
              {companies.map((company) => (
                <option key={company.id} value={company.id}>{company.name}</option>
              ))}
            </select>
          )}
          {assignedToMeFilter && (
            <button
              type="button"
              onClick={() => setFilter('assigned_to_me', '')}
              className="inline-flex h-control-compact items-center rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 text-xs font-medium text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-300"
            >
              {tIncidents('filters.assignedToMeActive')}
            </button>
          )}
          {unassignedFilter && (
            <button
              type="button"
              onClick={() => setFilter('unassigned', '')}
              className="inline-flex h-control-compact items-center rounded-full border border-violet-500/30 bg-violet-500/10 px-3 text-xs font-medium text-violet-700 hover:bg-violet-500/15"
            >
              {tIncidents('filters.unassignedActive')}
            </button>
          )}
          {staleFilter && (
            <button
              type="button"
              onClick={() => setFilter('stale', '')}
              className="inline-flex h-control-compact items-center rounded-full border border-blue-500/30 bg-blue-500/10 px-3 text-xs font-medium text-blue-700 hover:bg-blue-500/15"
            >
              {tIncidents('filters.staleActive')}
            </button>
          )}
          {agingFilter && (
            <button
              type="button"
              onClick={() => setFilter('aging', '')}
              className="inline-flex h-control-compact items-center rounded-full border border-red-500/30 bg-red-500/10 px-3 text-xs font-medium text-red-700 hover:bg-red-500/15"
            >
              {tIncidents('filters.agingActive')}
            </button>
          )}
        </div>
      </div>

      {!isEss && <IncidentBulkBar selectedIds={selectedIds} onClear={() => setSelectedIds([])} />}

      {loading ? (
        <Spinner />
      ) : (
        <DataTable
          columns={columns}
          data={data}
          visibleColumns={params.cols}
          onColumnsChange={setCols}
          sortKey={params.sort}
          sortDir={params.dir}
          onSort={setSort}
          columnFilters={params.columnFilters}
          onColumnFilter={setColumnFilter}
          emptyMessage={
            params.search
              ? tIncidents('emptySearch', { query: params.search })
              : tIncidents('empty')
          }
          onRowClick={(inc) => navigate(`/incidents/${inc.id}`, { state: { listParams: apiParams } })}
          selectable={!isEss}
          selectedIds={selectedIds}
          onSelectionChange={setSelectedIds}
          pagination={
            pagination && pagination.pages > 1
              ? {
                  page: params.page,
                  pages: pagination.pages,
                  total: pagination.total,
                  onPageChange: setPage,
                }
              : undefined
          }
        />
      )}
    </>
  );
}
