/* SPDX-License-Identifier: AGPL-3.0-only */
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useTranslations } from 'use-intl';
import { releases } from '@/api/client';
import type { Release } from '@/api/client';
import PageHeader from '@/components/PageHeader';
import Badge from '@/components/Badge';
import Spinner from '@/components/Spinner';
import SearchBar from '@/components/SearchBar';
import DataTable, { type DataColumnDef } from '@/components/DataTable';
import { useListParams } from '@/hooks/useListParams';
import { useStatusLabel } from '@/i18n/hooks';
import { formatDateTime } from '@/utils/dateTime';

const DEFAULT_COLS = ['number', 'title', 'status', 'release_type', 'owner_name', 'planned_start'];
const STATUS_FILTERS = ['all', 'planned', 'in_progress', 'deployed', 'cancelled'] as const;
const PAGE_SIZE = 20;

export default function ReleasesPage() {
  const t = useTranslations('pages.releases');
  const tFields = useTranslations('common.fields');
  const tStates = useTranslations('common.states');
  const tTable = useTranslations('common.table');
  const statusLabel = useStatusLabel();
  const navigate = useNavigate();
  const { params, setSearch, setSort, setCols, setFilter, setColumnFilter, setPage } = useListParams({
    defaultCols: DEFAULT_COLS,
    filterKeys: ['status'],
    storageKey: 'releases',
  });
  const [items, setItems] = useState<Release[]>([]);
  const [total, setTotal] = useState(0);
  const [pages, setPages] = useState(1);
  const [error, setError] = useState('');
  const statusFilter = params.filters.status || 'all';

  const listQuery = useMemo(() => {
    const query: Record<string, string> = {};
    if (params.search) query.search = params.search;
    if (statusFilter !== 'all') query.status = statusFilter;
    if (params.sort) {
      query.sort_by = params.sort;
      query.sort_dir = params.dir;
    }
    for (const [col, val] of Object.entries(params.columnFilters)) {
      if (val) query[`cf.${col}`] = val;
    }
    return query;
  }, [params.search, params.sort, params.dir, params.columnFilters, statusFilter]);

  const queryKey = `${params.page}|${JSON.stringify(listQuery)}`;
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const loading = loadedKey !== queryKey;

  useEffect(() => {
    let cancelled = false;
    releases.list(listQuery, params.page, PAGE_SIZE)
      .then((res) => {
        if (cancelled) return;
        setItems(res.releases);
        setTotal(res.pagination?.total ?? res.releases.length);
        setPages(res.pagination?.pages ?? 1);
        setError('');
        setLoadedKey(queryKey);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : t('loadFailed'));
        setLoadedKey(queryKey);
      });
    return () => { cancelled = true; };
  }, [listQuery, params.page, queryKey, t]);

  useEffect(() => {
    if (pages > 0 && params.page > pages) setPage(pages);
  }, [pages, params.page, setPage]);

  const columns = useMemo((): DataColumnDef<Release>[] => [
    {
      key: 'number',
      label: t('number'),
      sortable: true,
      render: (release) => (
        <Link to={`/releases/${release.id}`} onClick={(event) => event.stopPropagation()} className="font-medium text-primary hover:underline">
          {release.number}
        </Link>
      ),
    },
    { key: 'title', label: tFields('title'), sortable: true, render: (release) => <span className="text-gray-900">{release.title}</span> },
    { key: 'status', label: t('status'), sortable: true, render: (release) => <Badge value={release.status} /> },
    { key: 'release_type', label: t('type'), sortable: true, render: (release) => <span className="capitalize text-gray-600">{t(`types.${release.release_type}` as 'types.minor')}</span> },
    { key: 'owner_name', label: t('owner'), sortable: true, render: (release) => <span className="text-gray-600">{release.owner_name || tTable('emDash')}</span> },
    {
      key: 'planned_start',
      label: t('plannedStart'),
      sortable: true,
      render: (release) => <span className="text-gray-500">{release.planned_start ? formatDateTime(release.planned_start) : tTable('emDash')}</span>,
    },
  ], [t, tFields, tTable]);

  if (loading && items.length === 0 && !error) return <Spinner />;

  return (
    <>
      <PageHeader
        title={t('title')}
        description={t('description')}
        action={
          <Link to="/releases/new" className="px-4 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors">
            {t('newRelease')}
          </Link>
        }
      />
      {error && (
        <div className="mb-4 px-4 py-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">{error}</div>
      )}
      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <div className="w-full sm:w-80">
          <SearchBar value={params.search} onChange={setSearch} placeholder={t('searchPlaceholder')} />
        </div>
        <div className="flex gap-2 flex-wrap items-center">
          {STATUS_FILTERS.map((filter) => (
            <button
              key={filter}
              type="button"
              onClick={() => setFilter('status', filter === 'all' ? '' : filter)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                statusFilter === filter
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-50'
              }`}
            >
              {filter === 'all' ? tStates('all') : statusLabel(filter)}
            </button>
          ))}
        </div>
        <div className="ml-auto text-sm text-gray-500 self-center">
          {t('count', { count: total })}
        </div>
      </div>
      <DataTable
        columns={columns}
        data={items}
        visibleColumns={params.cols}
        onColumnsChange={setCols}
        sortKey={params.sort}
        sortDir={params.dir}
        onSort={setSort}
        columnFilters={params.columnFilters}
        onColumnFilter={setColumnFilter}
        emptyMessage={params.search ? t('emptySearch', { query: params.search }) : t('empty')}
        onRowClick={(release) => navigate(`/releases/${release.id}`)}
        pagination={pages > 1 ? { page: params.page, pages, total, onPageChange: setPage } : undefined}
      />
    </>
  );
}
