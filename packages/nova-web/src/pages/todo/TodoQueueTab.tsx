/* SPDX-License-Identifier: AGPL-3.0-only */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { useTranslations } from 'use-intl';
import SearchBar from '@/components/SearchBar';
import Spinner from '@/components/Spinner';
import DataTable, { type DataColumnDef } from '@/components/DataTable';
import { useListParams } from '@/hooks/useListParams';
import type { Pagination } from '@/api/client';

type QueueResult<T> = {
  rows: T[];
  pagination?: Pagination | null;
};

export default function TodoQueueTab<T extends { id: string }>({
  storageKey,
  prefix,
  defaultCols,
  columns,
  emptyMessage,
  searchPlaceholder,
  load,
  rowPath,
  extraFilters,
}: {
  storageKey: string;
  prefix: string;
  defaultCols: string[];
  columns: DataColumnDef<T>[];
  emptyMessage: string;
  searchPlaceholder: string;
  load: (args: { search: string; sort: string; dir: string; page: number }) => Promise<QueueResult<T>>;
  rowPath: (row: T) => string;
  extraFilters?: ReactNode;
}) {
  const tTodo = useTranslations('pages.todo');
  const navigate = useNavigate();
  const { params, setSearch, setSort, setCols, setPage } = useListParams({
    defaultCols,
    filterKeys: [],
    storageKey,
    prefix,
  });
  const [rows, setRows] = useState<T[]>([]);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const fetchKey = `${params.page}|${params.search}|${params.sort}|${params.dir}`;
  const [prevFetchKey, setPrevFetchKey] = useState(fetchKey);
  if (fetchKey !== prevFetchKey) {
    setPrevFetchKey(fetchKey);
    setLoading(true);
  }

  useEffect(() => {
    let cancelled = false;
    load({
      search: params.search,
      sort: params.sort,
      dir: params.dir,
      page: params.page,
    }).then((result) => {
      if (cancelled) return;
      setRows(result.rows);
      setPagination(result.pagination ?? null);
      setError('');
      setLoading(false);
    }).catch((err: unknown) => {
      if (cancelled) return;
      setError(err instanceof Error ? err.message : tTodo('loadFailed'));
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [fetchKey, load, params.dir, params.page, params.search, params.sort, tTodo]);

  const visibleColumns = useMemo(() => columns, [columns]);

  return (
    <>
      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <div className="w-full sm:w-80">
          <SearchBar value={params.search} onChange={setSearch} placeholder={searchPlaceholder} />
        </div>
        {extraFilters}
      </div>
      {error && (
        <div className="mb-4 px-4 py-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">{error}</div>
      )}
      {loading ? (
        <Spinner />
      ) : (
        <DataTable
          columns={visibleColumns}
          data={rows}
          visibleColumns={params.cols}
          onColumnsChange={setCols}
          sortKey={params.sort}
          sortDir={params.dir}
          onSort={setSort}
          emptyMessage={params.search ? tTodo('emptySearchGeneric', { query: params.search }) : emptyMessage}
          onRowClick={(row) => navigate(rowPath(row))}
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
