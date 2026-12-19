/* SPDX-License-Identifier: AGPL-3.0-only */
import { useCallback, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useTranslations } from 'use-intl';
import { problems as problemsApi } from '../../api/client';
import type { Problem } from '../../api/client';
import { useProblemsList, useInvalidateProblems, useInvalidateReferenceData } from '@/hooks/queries';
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
import { PROBLEM_BULK_ACTIONS, PROBLEM_PRIORITY_OPTIONS, PROBLEM_STATUS_OPTIONS } from './problemListConfig';
import { RecurrenceCandidatesModal } from './RecurrenceCandidatesModal';

const DEFAULT_COLS = ['number', 'title', 'status', 'priority', 'assignment_group_name', 'incident_count', 'updated_at'];
const PRESETS_KEY = 'nova_filter_presets_problems';
const PROBLEM_CSV_HEADERS: (keyof Problem & string)[] = [
  'number', 'title', 'status', 'priority', 'assignment_group_name', 'assigned_to_name',
  'incident_count', 'open_incident_count', 'updated_at', 'created_at',
];

type ProblemListLabels = {
  field: ReturnType<typeof useFieldLabel>;
  emDash: string;
};

function buildColumns(listParams: Record<string, string>, labels: ProblemListLabels): DataColumnDef<Problem>[] {
  return [
    {
      key: 'number',
      label: labels.field('number'),
      sortable: true,
      defaultVisible: true,
      render: (p) => (
        <Link
          to={`/problems/${p.id}`}
          state={{ listParams }}
          className="text-primary font-medium hover:text-primary/80"
          onClick={(e) => e.stopPropagation()}
        >
          {p.number}
        </Link>
      ),
    },
    { key: 'title', label: labels.field('title'), sortable: true, defaultVisible: true, render: (p) => p.title },
    { key: 'status', label: labels.field('status'), sortable: true, defaultVisible: true, render: (p) => <Badge value={p.status} /> },
    { key: 'priority', label: labels.field('priority'), sortable: true, defaultVisible: true, render: (p) => <span className="capitalize">{p.priority}</span> },
    { key: 'category', label: labels.field('category'), sortable: true, defaultVisible: false, render: (p) => p.category || labels.emDash },
    { key: 'assignment_group_name', label: labels.field('assignmentGroup'), sortable: true, defaultVisible: true, render: (p) => p.assignment_group_name || labels.emDash },
    { key: 'assigned_to_name', label: labels.field('assignedTo'), sortable: true, defaultVisible: false, render: (p) => p.assigned_to_name || labels.emDash },
    { key: 'incident_count', label: labels.field('incidentCount'), sortable: false, defaultVisible: true, render: (p) => String(p.incident_count || 0) },
    { key: 'open_incident_count', label: labels.field('openIncidentCount'), sortable: false, defaultVisible: false, render: (p) => String(p.open_incident_count || 0) },
    { key: 'updated_at', label: labels.field('updated'), sortable: true, defaultVisible: true, render: (p) => formatDate(p.updated_at) },
    { key: 'created_at', label: labels.field('created'), sortable: true, defaultVisible: false, render: (p) => formatDate(p.created_at) },
  ];
}

export default function ProblemsPage() {
  const tProblems = useTranslations('pages.problems');
  const tList = useTranslations('common.list');
  const tActions = useTranslations('common.actions');
  const tMaster = useTranslations('common.masterData');
  const tTable = useTranslations('common.table');
  const fieldLabel = useFieldLabel();
  const statusLabel = useStatusLabel();
  const listLabels = useMemo<ProblemListLabels>(
    () => ({ field: fieldLabel, emDash: tTable('emDash') }),
    [fieldLabel, tTable],
  );

  const { user } = useAuth();
  const isAgent = isAgentRole(user?.roles);
  const { params, setSearch, setSort, setCols, setPage, setFilter, setColumnFilter, update } = useListParams({
    defaultCols: DEFAULT_COLS,
    filterKeys: ['status', 'priority'],
    storageKey: 'problems',
  });
  const navigate = useNavigate();
  const { exporting, exportCsv } = useCsvExport('problems');
  const [bulkLoading, setBulkLoading] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const invalidateProblems = useInvalidateProblems();
  const invalidateReference = useInvalidateReferenceData();
  const [showRecurrenceModal, setShowRecurrenceModal] = useState(false);

  const status = params.filters.status || 'all';
  const priority = params.filters.priority || 'all';

  const getListParams = useCallback((): Record<string, string> => {
    const lp: Record<string, string> = {};
    if (status !== 'all') lp.status = status;
    if (priority !== 'all') lp.priority = priority;
    if (params.search) lp.search = params.search;
    if (params.sort) {
      lp.sort_by = params.sort;
      lp.sort_dir = params.dir;
    }
    return lp;
  }, [status, priority, params.search, params.sort, params.dir]);

  const apiParams = useMemo(() => {
    const p = getListParams();
    for (const [col, val] of Object.entries(params.columnFilters)) {
      if (val) p[`cf.${col}`] = val;
    }
    return p;
  }, [getListParams, params.columnFilters]);

  const { data: listResult, isLoading: loading, isFetching } = useProblemsList(apiParams, params.page);
  const data: Problem[] = listResult?.problems ?? [];
  const pagination = listResult?.pagination ?? null;
  const selectionKey = `${params.page}|${isFetching}|${JSON.stringify(apiParams)}`;
  const [selectedIds, setSelectedIds] = useResettingState<string[]>([], selectionKey);

  const columns = useMemo(() => buildColumns(getListParams(), listLabels), [getListParams, listLabels]);
  const hasActiveFilter = !!params.search || status !== 'all' || priority !== 'all' || Object.values(params.columnFilters).some(Boolean);

  const handleBulkClose = async () => {
    if (selectedIds.length === 0) return;
    setBulkLoading(true);
    try {
      await Promise.all(selectedIds.map((id) => problemsApi.lifecycle(id, { action: 'complete' })));
      setSelectedIds([]);
      setConfirmClose(false);
      invalidateProblems();
      invalidateReference.problemPicker();
    } finally {
      setBulkLoading(false);
    }
  };

  return (
    <>
      <PageHeader
        title={tProblems('title')}
        description={tProblems('description')}
        action={
          <div className="flex items-center gap-2">
            {isAgent && (
              <Button variant="outline" onClick={() => setShowRecurrenceModal(true)}>
                {tProblems('createFromRecurring')}
              </Button>
            )}
            {isAgent && (
              <Link to="/known-errors" className="px-4 py-2 border border-gray-200 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors">
                {tProblems('knownErrorDatabase')}
              </Link>
            )}
            <Link to="/problems/new" className="px-4 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors">
              + {tProblems('newProblem')}
            </Link>
          </div>
        }
      />
      {showRecurrenceModal && (
        <RecurrenceCandidatesModal onClose={() => setShowRecurrenceModal(false)} />
      )}
      {isAgent && (
        <FilterPresetsBar
          storageKey={PRESETS_KEY}
          current={{ search: params.search, status, priority, columnFilters: params.columnFilters }}
          hasActiveFilter={hasActiveFilter}
          onApply={(preset) => update({
            search: preset.search,
            filters: { status: preset.status, priority: preset.priority },
            columnFilters: preset.columnFilters,
            page: 1,
          })}
        />
      )}
      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <div className="w-full sm:w-80">
          <SearchBar value={params.search} onChange={setSearch} placeholder={tProblems('searchPlaceholder')} />
        </div>
        <div className="flex gap-2 flex-wrap items-center">
          {PROBLEM_STATUS_OPTIONS.map((s) => (
            <button
              key={s}
              onClick={() => setFilter('status', s === 'all' ? '' : s)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${status === s ? 'bg-primary text-primary-foreground' : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-50'}`}
            >
              {s === 'all' ? tList('allStatuses') : statusLabel(s)}
            </button>
          ))}
        </div>
        <div className="flex gap-2 flex-wrap items-center">
          {PROBLEM_PRIORITY_OPTIONS.map((p) => (
            <button
              key={p}
              onClick={() => setFilter('priority', p === 'all' ? '' : p)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors capitalize ${priority === p ? 'bg-primary text-primary-foreground' : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-50'}`}
            >
              {p === 'all' ? tList('allStatuses') : statusLabel(p)}
            </button>
          ))}
          {isAgent && (
            <Button
              size="sm"
              variant="outline"
              disabled={exporting}
              onClick={() => exportCsv(PROBLEM_CSV_HEADERS, selectedIds, data, (page) =>
                problemsApi.list(apiParams, page, 100).then((r) => ({ rows: r.problems, pages: r.pagination.pages })),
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
            {PROBLEM_BULK_ACTIONS.map((action) => (
              confirmClose ? (
                <span key={action.id} className="inline-flex items-center gap-2">
                  <span className="text-xs text-gray-600">{tProblems('bulk.confirmClose', { count: selectedIds.length })}</span>
                  <Button size="sm" variant="warning" disabled={bulkLoading} onClick={handleBulkClose}>{tMaster('confirm')}</Button>
                  <button onClick={() => setConfirmClose(false)} className="text-xs text-gray-500 hover:text-gray-700">{tActions('cancel')}</button>
                </span>
              ) : (
                <Button key={action.id} size="sm" variant={action.variant} onClick={() => setConfirmClose(true)}>
                  {tProblems('bulk.closeProblems')}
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
              ? tProblems('emptySearch', { query: params.search })
              : tProblems('empty')
          }
          onRowClick={(p) => navigate(`/problems/${p.id}`, { state: { listParams: getListParams() } })}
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
