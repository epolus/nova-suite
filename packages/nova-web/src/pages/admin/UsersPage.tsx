/* SPDX-License-Identifier: AGPL-3.0-only */
import { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useTranslations } from 'use-intl';
import {
  admin,
  type AdminUser,
} from '../../api/client';
import PageHeader from '../../components/PageHeader';
import Spinner from '../../components/Spinner';
import SearchBar from '../../components/SearchBar';
import DataTable from '../../components/DataTable';
import { useListParams } from '../../hooks/useListParams';
import { buildUserColumns } from './userColumns';

const DEFAULT_COLS = ['user', 'title', 'user_id', 'department_name', 'manager_name', 'roles', '_status'];
const PAGE_SIZE_OPTIONS = [20, 50, 100];
const DEFAULT_PAGE_SIZE = 20;

export default function UsersPage() {
  const tPage = useTranslations('pages.admin.usersPage');
  const tFields = useTranslations('common.fields');
  const tTable = useTranslations('common.table');
  const tStates = useTranslations('common.states');

  const { params, setSearch, setSort, setCols, setPage, setFilter, setColumnFilter } = useListParams({
    defaultCols: DEFAULT_COLS,
    filterKeys: ['active'],
    storageKey: 'admin_users',
  });
  const [searchParams, setSearchParams] = useSearchParams();

  const [users, setUsers] = useState<AdminUser[]>([]);
  const [total, setTotal] = useState(0);
  const [pages, setPages] = useState(1);
  const navigate = useNavigate();

  const activeFilter = params.filters.active || 'all';
  const pageSize = useMemo(() => {
    const raw = Number.parseInt(searchParams.get('limit') || String(DEFAULT_PAGE_SIZE), 10);
    if (!Number.isFinite(raw) || raw < 1) return DEFAULT_PAGE_SIZE;
    return PAGE_SIZE_OPTIONS.includes(raw) ? raw : DEFAULT_PAGE_SIZE;
  }, [searchParams]);

  const setPageSize = useCallback((size: number) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (size === DEFAULT_PAGE_SIZE) next.delete('limit');
      else next.set('limit', String(size));
      next.delete('page');
      return next;
    }, { replace: true });
  }, [setSearchParams]);

  const listQuery = useMemo(() => {
    const query: Record<string, string> = {
      page: String(params.page),
      limit: String(pageSize),
    };
    if (activeFilter && activeFilter !== 'all') query.active = activeFilter;
    if (params.search) query.search = params.search;
    if (params.sort) {
      query.sort_by = params.sort;
      query.sort_dir = params.dir;
    }
    for (const [col, val] of Object.entries(params.columnFilters)) {
      if (val) query[`cf.${col}`] = val;
    }
    return query;
  }, [activeFilter, pageSize, params.columnFilters, params.dir, params.page, params.search, params.sort]);

  const queryKey = JSON.stringify(listQuery);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const loading = loadedKey !== queryKey;

  useEffect(() => {
    let cancelled = false;
    admin.users(listQuery)
      .then((usersRes) => {
        if (cancelled) return;
        setUsers(usersRes.users);
        setTotal(usersRes.pagination?.total ?? usersRes.users.length);
        setPages(usersRes.pagination?.total_pages ?? 1);
        setLoadedKey(queryKey);
      })
      .catch((err) => {
        if (cancelled) return;
        console.error('Failed to load admin data:', err);
        setLoadedKey(queryKey);
      });
    return () => { cancelled = true; };
  }, [listQuery, queryKey]);

  useEffect(() => {
    if (pages > 0 && params.page > pages) setPage(pages);
  }, [params.page, pages, setPage]);

  const getListParams = useCallback((): Record<string, string> => {
    const lp: Record<string, string> = {};
    if (activeFilter && activeFilter !== 'all') lp.active = activeFilter;
    if (params.search) lp.search = params.search;
    if (params.sort) {
      lp.sort_by = params.sort;
      lp.sort_dir = params.dir;
    }
    if (pageSize !== DEFAULT_PAGE_SIZE) lp.limit = String(pageSize);
    for (const [col, val] of Object.entries(params.columnFilters)) {
      if (val) lp[`cf.${col}`] = val;
    }
    return lp;
  }, [activeFilter, params.search, params.sort, params.dir, params.columnFilters, pageSize]);

  const columns = useMemo(
    () => buildUserColumns(tFields, tTable, tStates, tPage),
    [tFields, tPage, tStates, tTable],
  );

  if (loading) return <Spinner />;

  return (
    <>
      <PageHeader
        title={tPage('title')}
        description={tPage('description')}
        action={
          <button
            onClick={() => navigate('/admin/users/new', { state: { listParams: getListParams() } })}
            className="px-4 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors"
          >
            {tPage('newUser')}
          </button>
        }
      />

      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <div className="w-full sm:w-80">
          <SearchBar
            value={params.search}
            onChange={setSearch}
            placeholder={tPage('searchPlaceholder')}
          />
        </div>
        <div className="flex gap-2 items-center">
          {(['all', 'active', 'inactive'] as const).map((f) => (
            <button
              key={f}
              onClick={() => setFilter('active', f === 'all' ? '' : f)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors capitalize ${
                (activeFilter === f || (f === 'all' && !activeFilter))
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-50'
              }`}
            >
              {f === 'all' ? tStates('all') : f === 'active' ? tStates('active') : tStates('inactive')}
            </button>
          ))}
        </div>
        <div className="ml-auto text-sm text-gray-500 self-center">
          {tPage('count', { count: total })}
        </div>
      </div>

      <DataTable
        columns={columns}
        data={users}
        visibleColumns={params.cols}
        onColumnsChange={setCols}
        sortKey={params.sort}
        sortDir={params.dir}
        onSort={setSort}
        columnFilters={params.columnFilters}
        onColumnFilter={setColumnFilter}
        emptyMessage={params.search ? tPage('emptySearch', { query: params.search }) : tPage('empty')}
        onRowClick={(u) => navigate(`/admin/users/${u.id}`, { state: { listParams: getListParams() } })}
        pagination={{
          page: params.page,
          pages,
          total,
          onPageChange: setPage,
          pageSize,
          pageSizeOptions: PAGE_SIZE_OPTIONS,
          onPageSizeChange: setPageSize,
        }}
      />
    </>
  );
}
