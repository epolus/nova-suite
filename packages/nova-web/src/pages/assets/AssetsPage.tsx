/* SPDX-License-Identifier: AGPL-3.0-only */
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useTranslations } from 'use-intl';
import { assets } from '@/api/client';
import type { Asset } from '@/api/client';
import PageHeader from '@/components/PageHeader';
import Badge from '@/components/Badge';
import Spinner from '@/components/Spinner';
import SearchBar from '@/components/SearchBar';
import DataTable, { type DataColumnDef } from '@/components/DataTable';
import { useListParams } from '@/hooks/useListParams';
import { formatDateTime } from '@/utils/dateTime';

const DEFAULT_COLS = ['asset_tag', 'name', 'category', 'status', 'owner_name', 'linked_ci_name', 'updated_at'];
const PAGE_SIZE = 20;

export default function AssetsPage() {
  const navigate = useNavigate();
  const t = useTranslations('pages.assets');
  const tTable = useTranslations('common.table');
  const { params, setSearch, setSort, setCols, setPage, setColumnFilter } = useListParams({
    defaultCols: DEFAULT_COLS,
    storageKey: 'assets',
  });
  const [items, setItems] = useState<Asset[]>([]);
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
    assets.list(listQuery)
      .then((res) => {
        if (cancelled) return;
        setItems(res.assets);
        setTotal(res.pagination?.total ?? res.assets.length);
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

  const columns = useMemo((): DataColumnDef<Asset>[] => [
    {
      key: 'asset_tag',
      label: t('assetTag'),
      sortable: true,
      render: (asset) => <span className="font-medium text-primary">{asset.asset_tag}</span>,
    },
    {
      key: 'name',
      label: t('name'),
      sortable: true,
      render: (asset) => <span className="text-gray-900">{asset.name}</span>,
    },
    {
      key: 'category',
      label: t('category'),
      sortable: true,
      render: (asset) => <span className="capitalize text-gray-600">{asset.category}</span>,
    },
    {
      key: 'status',
      label: t('status'),
      sortable: true,
      render: (asset) => <Badge value={asset.status} />,
    },
    {
      key: 'owner_name',
      label: t('owner'),
      sortable: true,
      render: (asset) => <span className="text-gray-600">{asset.owner_name || tTable('emDash')}</span>,
    },
    {
      key: 'linked_ci_name',
      label: t('configurationItem'),
      sortable: true,
      render: (asset) => asset.linked_ci_id ? (
        <Link
          to={`/cmdb/${asset.linked_ci_id}`}
          onClick={(event) => event.stopPropagation()}
          className="text-primary hover:underline"
        >
          {asset.linked_ci_name || asset.linked_ci_id}
        </Link>
      ) : (
        <span className="text-gray-400">{tTable('emDash')}</span>
      ),
    },
    {
      key: 'updated_at',
      label: t('updated'),
      sortable: true,
      render: (asset) => <span className="text-gray-500">{formatDateTime(asset.updated_at)}</span>,
    },
  ], [t, tTable]);

  if (loading) return <Spinner />;

  return (
    <>
      <PageHeader
        title={t('title')}
        description={t('description')}
        action={
          <Link to="/assets/new" className="px-4 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors">
            {t('newAsset')}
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
        onRowClick={(asset) => navigate(`/assets/${asset.id}`)}
        pagination={
          pages > 1
            ? {
                page: params.page,
                pages,
                total,
                onPageChange: setPage,
              }
            : undefined
        }
      />
    </>
  );
}
