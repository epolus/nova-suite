/* SPDX-License-Identifier: AGPL-3.0-only */
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useTranslations } from 'use-intl';
import { itam } from '@/api/client';
import type { SoftwareEntitlement } from '@/api/client';
import PageHeader from '@/components/PageHeader';
import Spinner from '@/components/Spinner';
import SearchBar from '@/components/SearchBar';
import DataTable, { type DataColumnDef } from '@/components/DataTable';
import { Button } from '@/components/ui/button';
import { useListParams } from '@/hooks/useListParams';
import { formatDate } from '@/utils/dateTime';

const DEFAULT_COLS = ['product_name', 'license_type', 'seats_used', 'contract_number', 'expires_at'];
const PAGE_SIZE = 20;

export default function LicensesPage() {
  const navigate = useNavigate();
  const t = useTranslations('pages.licenses');
  const tTable = useTranslations('common.table');
  const { params, setSearch, setSort, setCols, setPage, setColumnFilter } = useListParams({
    defaultCols: DEFAULT_COLS,
    storageKey: 'licenses',
  });
  const [items, setItems] = useState<SoftwareEntitlement[]>([]);
  const [total, setTotal] = useState(0);
  const [pages, setPages] = useState(1);
  const [error, setError] = useState('');

  const listQuery = useMemo(() => {
    const query: Record<string, string> = {
      page: String(params.page),
      limit: String(PAGE_SIZE),
    };
    if (params.search) query.search = params.search;
    if (params.sort) {
      query.sort_by = params.sort;
      query.sort_dir = params.dir;
    }
    for (const [col, val] of Object.entries(params.columnFilters)) {
      if (val) query[`cf.${col}`] = val;
    }
    return query;
  }, [params.columnFilters, params.dir, params.page, params.search, params.sort]);

  const queryKey = JSON.stringify(listQuery);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const loading = loadedKey !== queryKey;

  useEffect(() => {
    let cancelled = false;
    itam.entitlements(listQuery)
      .then((res) => {
        if (cancelled) return;
        setItems(res.entitlements);
        setTotal(res.pagination?.total ?? res.entitlements.length);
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
  }, [listQuery, queryKey, t]);

  useEffect(() => {
    if (pages > 0 && params.page > pages) setPage(pages);
  }, [params.page, pages, setPage]);

  const columns = useMemo((): DataColumnDef<SoftwareEntitlement>[] => [
    {
      key: 'product_name',
      label: t('productName'),
      sortable: true,
      render: (row) => <span className="font-medium text-primary">{row.product_name}</span>,
    },
    {
      key: 'license_type',
      label: t('licenseType'),
      sortable: true,
      render: (row) => <span className="capitalize text-gray-600">{t(`types.${row.license_type}` as 'types.subscription')}</span>,
    },
    {
      key: 'seats_used',
      label: t('seats'),
      sortable: true,
      render: (row) => <span className="text-gray-600">{t('seatUsage', { used: row.seats_used ?? 0, purchased: row.seats_purchased })}</span>,
    },
    {
      key: 'contract_number',
      label: t('contract'),
      sortable: true,
      render: (row) => <span className="text-gray-600">{row.contract_number || t('noContract')}</span>,
    },
    {
      key: 'expires_at',
      label: t('expiresAt'),
      sortable: true,
      render: (row) => <span className="text-gray-500">{row.expires_at ? formatDate(row.expires_at) : tTable('emDash')}</span>,
    },
  ], [t, tTable]);

  return (
    <>
      <PageHeader
        title={t('title')}
        description={t('description')}
        action={
          <Button asChild>
            <Link to="/licenses/new">{t('newEntitlement')}</Link>
          </Button>
        }
      />
      {error && <div className="mb-4 px-4 py-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">{error}</div>}
      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <div className="w-full sm:w-80">
          <SearchBar value={params.search} onChange={setSearch} placeholder={t('searchPlaceholder')} />
        </div>
        <div className="ml-auto text-sm text-gray-500 self-center">
          {t('count', { count: total })}
        </div>
      </div>
      {loading ? <Spinner /> : (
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
        onRowClick={(row) => navigate(`/licenses/${row.id}`)}
        pagination={pages > 1 ? { page: params.page, pages, total, onPageChange: setPage } : undefined}
      />
      )}
    </>
  );
}
