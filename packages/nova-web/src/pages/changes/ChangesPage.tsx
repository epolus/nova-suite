/* SPDX-License-Identifier: AGPL-3.0-only */
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useTranslations } from 'use-intl';
import { changes } from '../../api/client';
import type { Change } from '../../api/client';
import { useChangesList, useInvalidateChanges } from '@/hooks/queries';
import PageHeader from '../../components/PageHeader';
import Badge from '../../components/Badge';
import Spinner from '../../components/Spinner';
import SearchBar from '../../components/SearchBar';
import DataTable, { type DataColumnDef } from '../../components/DataTable';
import { Button } from '../../components/ui/button';
import { useListParams } from '../../hooks/useListParams';
import { useResettingState } from '../../hooks/useSyncedState';
import { useCsvExport } from '@/hooks/useCsvExport';
import FilterPresetsBar from '@/components/FilterPresetsBar';
import { formatDate } from '../../utils/dateTime';
import { useAuth } from '../../context/AuthContext';
import { isAgentRole } from '../../utils/roles';
import { useFieldLabel, useStatusLabel } from '@/i18n/hooks';
import { CHANGE_BULK_ACTIONS, CHANGE_RISK_OPTIONS, CHANGE_STATUS_OPTIONS } from './changeListConfig';

const DEFAULT_COLS = ['number', 'title', 'status', 'stage', 'risk_level', 'priority', 'scheduled_start', 'updated_at'];
const PRESETS_KEY = 'nova_filter_presets_changes';
const CHANGE_CSV_HEADERS: (keyof Change & string)[] = [
  'number', 'title', 'status', 'stage', 'risk_level', 'priority', 'change_type_name', 'assignment_group_name',
  'pending_approvals', 'conflict_count', 'scheduled_start', 'updated_at',
];

type ChangeListLabels = {
  field: ReturnType<typeof useFieldLabel>;
  emDash: string;
};

function buildColumns(listParams: Record<string, string>, labels: ChangeListLabels): DataColumnDef<Change>[] {
  return [
    {
      key: 'number',
      label: labels.field('number'),
      sortable: true,
      defaultVisible: true,
      render: (c) => (
        <Link
          to={`/changes/${c.id}`}
          state={{ listParams }}
          className="text-primary font-medium hover:text-primary/80"
          onClick={(e) => e.stopPropagation()}
        >
          {c.number}
        </Link>
      ),
    },
    { key: 'title', label: labels.field('title'), sortable: true, defaultVisible: true, render: (c) => c.title },
    { key: 'status', label: labels.field('status'), sortable: true, defaultVisible: true, render: (c) => <Badge value={c.status} /> },
    { key: 'stage', label: labels.field('stage'), sortable: true, defaultVisible: true, render: (c) => <span className="capitalize">{c.stage}</span> },
    { key: 'risk_level', label: labels.field('risk'), sortable: true, defaultVisible: true, render: (c) => <span className="capitalize">{c.risk_level.replace('_', ' ')}</span> },
    { key: 'priority', label: labels.field('priority'), sortable: true, defaultVisible: true, render: (c) => <span className="capitalize">{c.priority}</span> },
    { key: 'change_type_name', label: labels.field('type'), sortable: false, defaultVisible: false, render: (c) => c.change_type_name || labels.emDash },
    { key: 'assignment_group_name', label: labels.field('assignmentGroup'), sortable: false, defaultVisible: false, render: (c) => c.assignment_group_name || labels.emDash },
    { key: 'pending_approvals', label: labels.field('pendingApprovals'), sortable: false, defaultVisible: false, render: (c) => String(c.pending_approvals || 0) },
    { key: 'conflict_count', label: labels.field('conflicts'), sortable: false, defaultVisible: true, render: (c) => String(c.conflict_count || 0) },
    { key: 'scheduled_start', label: labels.field('scheduledStart'), sortable: true, defaultVisible: true, render: (c) => c.scheduled_start ? formatDate(c.scheduled_start) : labels.emDash },
    { key: 'updated_at', label: labels.field('updated'), sortable: true, defaultVisible: true, render: (c) => formatDate(c.updated_at) },
  ];
}

export default function ChangesPage() {
  const tChanges = useTranslations('pages.changes');
  const tList = useTranslations('common.list');
  const tActions = useTranslations('common.actions');
  const tMaster = useTranslations('common.masterData');
  const tTable = useTranslations('common.table');
  const fieldLabel = useFieldLabel();
  const statusLabel = useStatusLabel();
  const listLabels = useMemo<ChangeListLabels>(
    () => ({ field: fieldLabel, emDash: tTable('emDash') }),
    [fieldLabel, tTable],
  );

  const { user } = useAuth();
  const isAgent = isAgentRole(user?.roles);
  const { params, setSearch, setSort, setCols, setPage, setFilter, setColumnFilter, update } = useListParams({
    defaultCols: DEFAULT_COLS,
    filterKeys: ['status', 'risk_level'],
    storageKey: 'changes',
  });
  const { exporting, exportCsv } = useCsvExport('changes');
  const [bulkLoading, setBulkLoading] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const invalidateChanges = useInvalidateChanges();
  const navigate = useNavigate();
  const rawStatus = params.filters.status || '';
  const status = rawStatus || 'active';
  const risk = params.filters.risk_level || 'all';

  const apiParams = useMemo(() => {
    const p: Record<string, string> = {};
    if (status === 'active') {
      p.is_active = 'true';
      p.status_not_in = 'cancelled,rejected';
    } else if (status !== 'all') p.status = status;
    if (risk !== 'all') p.risk_level = risk;
    if (params.search) p.search = params.search;
    if (params.sort) {
      p.sort_by = params.sort;
      p.sort_dir = params.dir;
    }
    for (const [col, val] of Object.entries(params.columnFilters)) {
      if (val) p[`cf.${col}`] = val;
    }
    return p;
  }, [status, risk, params.search, params.sort, params.dir, params.columnFilters]);

  const { data: listResult, isLoading: loading, isFetching } = useChangesList(apiParams, params.page);
  const data: Change[] = listResult?.changes ?? [];
  const pagination = listResult?.pagination ?? null;
  const selectionKey = `${params.page}|${isFetching}|${JSON.stringify(apiParams)}`;
  const [selectedIds, setSelectedIds] = useResettingState<string[]>([], selectionKey);

  const columns = useMemo(() => buildColumns(apiParams, listLabels), [apiParams, listLabels]);
  const hasActiveFilter = !!params.search || status !== 'active' || risk !== 'all' || Object.values(params.columnFilters).some(Boolean);
  const handleBulkClose = async () => {
    if (selectedIds.length === 0) return;
    setBulkLoading(true);
    try {
      await Promise.all(selectedIds.map((id) => changes.update(id, { status: 'closed' })));
      setSelectedIds([]);
      setConfirmClose(false);
      invalidateChanges();
    } finally {
      setBulkLoading(false);
    }
  };

  return (
    <>
      <PageHeader
        title={tChanges('title')}
        description={tChanges('description')}
        action={
          <div className="flex items-center gap-2">
            <Link to="/changes/calendar" className="px-3 py-2 border border-gray-300 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-50">{tChanges('calendar')}</Link>
            <Link to="/changes/new" className="px-4 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:bg-primary/90">+ {tChanges('newChange')}</Link>
          </div>
        }
      />
      {isAgent && (
        <FilterPresetsBar
          storageKey={PRESETS_KEY}
          current={{ search: params.search, status: rawStatus, risk_level: risk, columnFilters: params.columnFilters }}
          hasActiveFilter={hasActiveFilter}
          onApply={(preset) => update({
            search: preset.search,
            filters: { status: preset.status, risk_level: preset.risk_level },
            columnFilters: preset.columnFilters,
            page: 1,
          })}
        />
      )}
      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <div className="w-full sm:w-80">
          <SearchBar value={params.search} onChange={setSearch} placeholder={tChanges('searchPlaceholder')} />
        </div>
        <div className="flex gap-2 flex-wrap items-center">
          {CHANGE_STATUS_OPTIONS.map((s) => (
            <button
              key={s}
              onClick={() => setFilter('status', s === 'active' ? '' : s)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${status === s ? 'bg-primary text-primary-foreground' : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-50'}`}
            >
              {s === 'all' ? tList('allStatuses') : statusLabel(s)}
            </button>
          ))}
        </div>
        <div className="flex gap-2 flex-wrap items-center">
          {CHANGE_RISK_OPTIONS.map((r) => (
            <button
              key={r}
              onClick={() => setFilter('risk_level', r === 'all' ? '' : r)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors capitalize ${risk === r ? 'bg-primary text-primary-foreground' : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-50'}`}
            >
              {r === 'all' ? tList('allStatuses') : statusLabel(r)}
            </button>
          ))}
          {isAgent && (
            <Button
              size="sm"
              variant="outline"
              disabled={exporting}
              onClick={() => exportCsv(CHANGE_CSV_HEADERS, selectedIds, data, (page) =>
                changes.list(apiParams, page, 100).then((r) => ({ rows: r.changes, pages: r.pagination.pages })),
              )}
            >
              {exporting ? tList('exporting') : tList('exportCsv')}
            </Button>
          )}
        </div>
      </div>
      {isAgent && selectedIds.length > 0 && (
        <div className="flex items-center gap-3 px-4 py-2.5 bg-primary/10 border border-primary/30 rounded-xl mb-4 flex-wrap">
          <span className="text-sm font-semibold text-primary">{tList('selected', { count: selectedIds.length })}</span>
          <div className="flex items-center gap-2 flex-wrap">
            {CHANGE_BULK_ACTIONS.map((action) => (
              confirmClose ? (
                <span key={action.id} className="inline-flex items-center gap-2">
                  <span className="text-xs text-gray-600">{tChanges('bulk.confirmClose', { count: selectedIds.length })}</span>
                  <Button size="sm" variant="warning" disabled={bulkLoading} onClick={handleBulkClose}>{tMaster('confirm')}</Button>
                  <button onClick={() => setConfirmClose(false)} className="text-xs text-gray-500 hover:text-gray-700">{tActions('cancel')}</button>
                </span>
              ) : (
                <Button key={action.id} size="sm" variant={action.variant} onClick={() => setConfirmClose(true)}>
                  {tChanges('bulk.closeChanges')}
                </Button>
              )
            ))}
          </div>
          <button onClick={() => { setSelectedIds([]); setConfirmClose(false); }} className="ml-auto text-xs text-primary hover:text-primary/80 font-medium">
            {tMaster('clearSelection')}
          </button>
        </div>
      )}
      {loading ? <Spinner /> : (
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
              ? tChanges('emptySearch', { query: params.search })
              : tChanges('empty')
          }
          onRowClick={(c) => navigate(`/changes/${c.id}`, { state: { listParams: apiParams } })}
          selectable={isAgent}
          selectedIds={selectedIds}
          onSelectionChange={setSelectedIds}
          pagination={pagination && pagination.pages > 1 ? {
            page: params.page,
            pages: pagination.pages,
            total: pagination.total,
            onPageChange: setPage,
          } : undefined}
        />
      )}
    </>
  );
}
