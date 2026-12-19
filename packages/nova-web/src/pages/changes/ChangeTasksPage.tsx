/* SPDX-License-Identifier: AGPL-3.0-only */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useTranslations } from 'use-intl';
import { changes } from '@/api/client';
import type { ChangeTaskListItem, Pagination } from '@/api/client';
import { useAuth } from '@/context/AuthContext';
import PageHeader from '@/components/PageHeader';
import Badge from '@/components/Badge';
import Spinner from '@/components/Spinner';
import SearchBar from '@/components/SearchBar';
import DataTable, { type DataColumnDef } from '@/components/DataTable';
import { useListParams } from '@/hooks/useListParams';
import { useStatusLabel } from '@/i18n/hooks';
import { formatDate } from '@/utils/dateTime';

const STATUS_OPTIONS = ['', 'pending', 'open', 'in_progress', 'closed', 'cancelled', 'all'] as const;
const SCOPE_OPTIONS = ['assigned_to_me', 'my_groups', 'all'] as const;
const DEFAULT_COLS = [
  'number', 'title', 'phase', 'status', 'change_number', 'change_title',
  'assignment_group_name', 'assigned_to_name', 'updated_at',
];

type Scope = (typeof SCOPE_OPTIONS)[number];

export default function ChangeTasksPage({
  lockedScope,
  embedded = false,
  storageKey,
  onChanged,
}: {
  lockedScope?: Exclude<Scope, 'all'>;
  embedded?: boolean;
  storageKey?: string;
  onChanged?: () => void;
}) {
  const t = useTranslations('pages.changeTasks');
  const tChanges = useTranslations('pages.changes');
  const tActions = useTranslations('common.actions');
  const tTable = useTranslations('common.table');
  const statusLabel = useStatusLabel();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { params, setSearch, setSort, setCols, setPage, setFilter } = useListParams({
    defaultCols: DEFAULT_COLS,
    filterKeys: ['status', 'scope'],
    storageKey: storageKey || (embedded ? 'todo_change_tasks' : 'change_tasks_page'),
    prefix: embedded ? 'ct_' : undefined,
  });

  const [data, setData] = useState<ChangeTaskListItem[]>([]);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionId, setActionId] = useState<string | null>(null);
  const [closeNotes, setCloseNotes] = useState<Record<string, string>>({});
  const [refreshKey, setRefreshKey] = useState(0);

  const statusFilter = params.filters.status || '';
  const scope = lockedScope || ((params.filters.scope as Scope) || 'assigned_to_me');
  const listKey = `${scope}|${params.page}|${statusFilter}|${params.search}|${params.sort}|${params.dir}|${refreshKey}`;
  const [prevListKey, setPrevListKey] = useState(listKey);
  if (listKey !== prevListKey) {
    setPrevListKey(listKey);
    setLoading(true);
  }

  const apiParams = useMemo(() => {
    const next: Record<string, string> = {};
    if (scope === 'assigned_to_me') next.assigned_to_me = 'true';
    if (scope === 'my_groups') next.my_groups = 'true';
    if (statusFilter === 'all') next.status = 'all';
    else if (statusFilter) next.status = statusFilter;
    if (params.search) next.search = params.search;
    if (params.sort) {
      next.sort_by = params.sort;
      next.sort_dir = params.dir;
    }
    return next;
  }, [scope, statusFilter, params.search, params.sort, params.dir]);

  useEffect(() => {
    let cancelled = false;
    changes.taskQueue(apiParams, params.page, 20).then((res) => {
      if (cancelled) return;
      setData(res.tasks);
      setPagination(res.pagination);
      setError('');
      setLoading(false);
    }).catch((err: unknown) => {
      if (cancelled) return;
      setError(err instanceof Error ? err.message : t('loadFailed'));
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [apiParams, params.page, refreshKey, t]);

  const refresh = useCallback(() => setRefreshKey((key) => key + 1), []);

  const updateTask = useCallback(async (task: ChangeTaskListItem, patch: Partial<ChangeTaskListItem>) => {
    setActionId(task.id);
    try {
      await changes.updateTask(task.change_id, task.id, patch);
      refresh();
      onChanged?.();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : tChanges('taskSaveFailed'));
    } finally {
      setActionId(null);
    }
  }, [onChanged, refresh, tChanges]);

  const columns = useMemo<DataColumnDef<ChangeTaskListItem>[]>(() => [
    {
      key: 'number',
      label: t('columns.number'),
      sortable: true,
      defaultVisible: true,
      render: (task) => (
        <Link
          to={`/change-tasks/${task.id}`}
          className="font-mono text-sm text-primary font-medium hover:text-primary/80"
          onClick={(e) => e.stopPropagation()}
        >
          {task.number}
        </Link>
      ),
    },
    {
      key: 'title',
      label: t('columns.task'),
      sortable: true,
      defaultVisible: true,
      render: (task) => (
        <div>
          <span className="font-medium text-gray-900">{task.title}</span>
          {task.description && <p className="text-xs text-gray-400 truncate max-w-xs">{task.description}</p>}
        </div>
      ),
    },
    {
      key: 'phase',
      label: t('columns.phase'),
      sortable: true,
      defaultVisible: true,
      render: (task) => <span className="text-sm text-gray-700">{tChanges(`taskPhases.${task.phase}`)}</span>,
    },
    {
      key: 'status',
      label: t('columns.status'),
      sortable: true,
      defaultVisible: true,
      render: (task) => <Badge value={task.status} />,
    },
    {
      key: 'change_number',
      label: t('columns.change'),
      sortable: true,
      defaultVisible: true,
      render: (task) => (
        <Link
          to={`/changes/${task.change_id}`}
          className="text-primary font-medium hover:text-primary/80 text-sm"
          onClick={(e) => e.stopPropagation()}
        >
          {task.change_number}
        </Link>
      ),
    },
    {
      key: 'change_title',
      label: t('columns.changeTitle'),
      sortable: true,
      defaultVisible: true,
      render: (task) => <span className="text-sm text-gray-700">{task.change_title}</span>,
    },
    {
      key: 'assignment_group_name',
      label: t('columns.group'),
      sortable: true,
      defaultVisible: true,
      render: (task) => <span className="text-sm text-gray-500">{task.assignment_group_name || tTable('emDash')}</span>,
    },
    {
      key: 'assigned_to_name',
      label: t('columns.assignedTo'),
      sortable: true,
      defaultVisible: true,
      render: (task) => <span className="text-sm text-gray-500">{task.assigned_to_name || t('unassigned')}</span>,
    },
    {
      key: 'updated_at',
      label: t('columns.updated'),
      sortable: true,
      defaultVisible: true,
      render: (task) => <span className="text-xs text-gray-500">{formatDate(task.updated_at)}</span>,
    },
  ], [t, tChanges, tTable]);

  const rowActions = useCallback((task: ChangeTaskListItem) => {
    const workable = task.status === 'open' || task.status === 'in_progress';
    if (!workable) {
      return task.status === 'pending'
        ? <span className="text-xs text-gray-500">{tChanges('taskPendingPhase')}</span>
        : null;
    }
    const busy = actionId === task.id;
    const notes = closeNotes[task.id] ?? '';
    return (
      <div className="flex items-center gap-1.5 flex-nowrap" onClick={(e) => e.stopPropagation()}>
        {!task.assigned_to && (
          <button
            type="button"
            disabled={busy || !user?.id}
            onClick={() => void updateTask(task, { assigned_to: user?.id || null })}
            className="px-2.5 py-1 text-xs font-medium text-primary border border-primary/30 rounded-md hover:bg-primary/10 disabled:opacity-50 whitespace-nowrap"
          >
            {t('assignToMe')}
          </button>
        )}
        {task.status === 'open' && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void updateTask(task, { status: 'in_progress' })}
            className="px-2.5 py-1 text-xs font-medium text-gray-700 border border-gray-300 rounded-md hover:bg-gray-50 disabled:opacity-50 whitespace-nowrap"
          >
            {tChanges('startTask')}
          </button>
        )}
        <input
          value={notes}
          onChange={(e) => setCloseNotes((prev) => ({ ...prev, [task.id]: e.target.value }))}
          placeholder={tChanges('closeNotes')}
          className="w-36 px-2 py-1 border border-gray-300 rounded-md text-xs"
        />
        <button
          type="button"
          disabled={busy || !notes.trim()}
          onClick={() => void updateTask(task, { status: 'closed', close_notes: notes.trim() })}
          className="px-2.5 py-1 text-xs font-medium bg-primary text-primary-foreground rounded-md hover:bg-primary/90 disabled:opacity-50 whitespace-nowrap"
        >
          {tChanges('closeTask')}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void updateTask(task, { status: 'cancelled' })}
          className="px-2.5 py-1 text-xs font-medium text-gray-700 border border-gray-300 rounded-md hover:bg-gray-50 disabled:opacity-50 whitespace-nowrap"
        >
          {tActions('cancel')}
        </button>
      </div>
    );
  }, [actionId, closeNotes, t, tActions, tChanges, updateTask, user?.id]);

  return (
    <>
      {!embedded && (
        <PageHeader title={t('title')} description={t('description')} />
      )}
      {error && (
        <div className="mb-4 px-4 py-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">{error}</div>
      )}
      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <div className="w-full sm:w-80">
          <SearchBar value={params.search} onChange={setSearch} placeholder={t('searchPlaceholder')} />
        </div>
        <div className="flex gap-2 flex-wrap items-center">
          {!lockedScope && SCOPE_OPTIONS.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setFilter('scope', item === 'assigned_to_me' ? '' : item)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                scope === item
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-50'
              }`}
            >
              {t(`scopes.${item}`)}
            </button>
          ))}
          {STATUS_OPTIONS.map((item) => (
            <button
              key={item || 'active'}
              type="button"
              onClick={() => setFilter('status', item)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                statusFilter === item
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-50'
              }`}
            >
              {item === '' ? t('filters.active') : item === 'all' ? t('filters.all') : statusLabel(item)}
            </button>
          ))}
        </div>
      </div>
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
          emptyMessage={params.search ? t('emptySearch', { query: params.search }) : t('empty')}
          onRowClick={(task) => navigate(`/change-tasks/${task.id}`)}
          rowActions={rowActions}
          pagination={
            pagination && pagination.pages > 1
              ? { page: params.page, pages: pagination.pages, total: pagination.total, onPageChange: setPage }
              : undefined
          }
        />
      )}
    </>
  );
}
