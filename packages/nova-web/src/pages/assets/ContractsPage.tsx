/* SPDX-License-Identifier: AGPL-3.0-only */
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useTranslations } from 'use-intl';
import { itam } from '@/api/client';
import type { Supplier, SupplierContract } from '@/api/client';
import PageHeader from '@/components/PageHeader';
import Badge from '@/components/Badge';
import Spinner from '@/components/Spinner';
import SearchBar from '@/components/SearchBar';
import DataTable, { type DataColumnDef } from '@/components/DataTable';
import { Button } from '@/components/ui/button';
import { useListParams } from '@/hooks/useListParams';
import { formatDate } from '@/utils/dateTime';
import { useStatusLabel } from '@/i18n/hooks';

const CONTRACT_COLS = ['number', 'name', 'supplier_name', 'contract_type', 'status', 'end_date'];
const SUPPLIER_COLS = ['name', 'contact_email', 'phone', 'is_active'];
const CONTRACT_STATUSES = ['draft', 'active', 'expired', 'cancelled'] as const;
const PAGE_SIZE = 20;

export default function ContractsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = searchParams.get('tab') === 'suppliers' ? 'suppliers' : 'contracts';
  const t = useTranslations('pages.contracts');
  const tTable = useTranslations('common.table');
  const statusLabel = useStatusLabel();

  const contractList = useListParams({
    defaultCols: CONTRACT_COLS,
    filterKeys: ['status'],
    storageKey: 'contracts',
  });
  const supplierList = useListParams({
    defaultCols: SUPPLIER_COLS,
    prefix: 's_',
    storageKey: 'suppliers',
  });

  const [contracts, setContracts] = useState<SupplierContract[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [total, setTotal] = useState(0);
  const [pages, setPages] = useState(1);
  const [error, setError] = useState('');

  const listQuery = useMemo(() => {
    if (tab === 'suppliers') {
      const query: Record<string, string> = {
        page: String(supplierList.params.page),
        limit: String(PAGE_SIZE),
      };
      if (supplierList.params.search) query.search = supplierList.params.search;
      if (supplierList.params.sort) {
        query.sort_by = supplierList.params.sort;
        query.sort_dir = supplierList.params.dir;
      }
      for (const [col, val] of Object.entries(supplierList.params.columnFilters)) {
        if (val) query[`cf.${col}`] = val;
      }
      return query;
    }
    const query: Record<string, string> = {
      page: String(contractList.params.page),
      limit: String(PAGE_SIZE),
    };
    if (contractList.params.search) query.search = contractList.params.search;
    if (contractList.params.filters.status) query.status = contractList.params.filters.status;
    if (contractList.params.sort) {
      query.sort_by = contractList.params.sort;
      query.sort_dir = contractList.params.dir;
    }
    for (const [col, val] of Object.entries(contractList.params.columnFilters)) {
      if (val) query[`cf.${col}`] = val;
    }
    return query;
  }, [contractList.params, supplierList.params, tab]);

  const queryKey = `${tab}|${JSON.stringify(listQuery)}`;
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const loading = loadedKey !== queryKey;

  useEffect(() => {
    let cancelled = false;
    const load = tab === 'suppliers'
      ? itam.suppliers(listQuery).then((res) => {
          if (cancelled) return;
          setSuppliers(res.suppliers);
          setTotal(res.pagination?.total ?? res.suppliers.length);
          setPages(res.pagination?.pages ?? 1);
        })
      : itam.contracts(listQuery).then((res) => {
          if (cancelled) return;
          setContracts(res.contracts);
          setTotal(res.pagination?.total ?? res.contracts.length);
          setPages(res.pagination?.pages ?? 1);
        });
    load
      .then(() => {
        if (cancelled) return;
        setError('');
        setLoadedKey(queryKey);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : t('loadFailed'));
        setLoadedKey(queryKey);
      });
    return () => { cancelled = true; };
  }, [listQuery, queryKey, t, tab]);

  const currentPage = tab === 'suppliers' ? supplierList.params.page : contractList.params.page;
  const setPage = tab === 'suppliers' ? supplierList.setPage : contractList.setPage;
  useEffect(() => {
    if (pages > 0 && currentPage > pages) setPage(pages);
  }, [currentPage, pages, setPage]);

  const contractColumns = useMemo((): DataColumnDef<SupplierContract>[] => [
    {
      key: 'number',
      label: t('contractNumber'),
      sortable: true,
      render: (row) => <span className="font-medium text-primary">{row.number}</span>,
    },
    { key: 'name', label: t('contractName'), sortable: true, render: (row) => <span className="text-gray-900">{row.name}</span> },
    { key: 'supplier_name', label: t('supplier'), sortable: true, render: (row) => <span className="text-gray-600">{row.supplier_name || tTable('emDash')}</span> },
    { key: 'contract_type', label: t('contractType'), sortable: true, render: (row) => <span className="capitalize text-gray-600">{t(`types.${row.contract_type}` as 'types.support')}</span> },
    { key: 'status', label: t('status'), sortable: true, render: (row) => <Badge value={row.status} /> },
    {
      key: 'end_date',
      label: t('endDate'),
      sortable: true,
      render: (row) => <span className="text-gray-500">{row.end_date ? formatDate(row.end_date) : t('noEndDate')}</span>,
    },
  ], [t, tTable]);

  const supplierColumns = useMemo((): DataColumnDef<Supplier>[] => [
    { key: 'name', label: t('supplierName'), sortable: true, render: (row) => <span className="font-medium text-primary">{row.name}</span> },
    { key: 'contact_email', label: t('contactEmail'), sortable: true, render: (row) => <span className="text-gray-600">{row.contact_email || t('noEmail')}</span> },
    { key: 'phone', label: t('phone'), sortable: true, render: (row) => <span className="text-gray-600">{row.phone || tTable('emDash')}</span> },
    {
      key: 'is_active',
      label: t('status'),
      sortable: true,
      render: (row) => <Badge value={row.is_active ? 'active' : 'inactive'} />,
    },
  ], [t, tTable]);

  const setTab = (next: 'contracts' | 'suppliers') => {
    const params = new URLSearchParams(searchParams);
    if (next === 'suppliers') params.set('tab', 'suppliers');
    else params.delete('tab');
    setSearchParams(params);
  };

  const search = tab === 'suppliers' ? supplierList.params.search : contractList.params.search;
  const statusFilter = contractList.params.filters.status || '';

  return (
    <>
      <PageHeader
        title={t('title')}
        description={t('description')}
        action={
          <div className="flex gap-2">
            <Button variant="outline" asChild>
              <Link to="/suppliers/new">{t('newSupplier')}</Link>
            </Button>
            <Button asChild>
              <Link to="/contracts/new">{t('newContract')}</Link>
            </Button>
          </div>
        }
      />
      {error && <div className="mb-4 px-4 py-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">{error}</div>}
      <div className="flex gap-2 mb-4">
        {(['contracts', 'suppliers'] as const).map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`inline-flex h-control-compact items-center rounded-full px-3 text-xs font-medium transition-colors ${
              tab === key
                ? 'bg-primary text-primary-foreground'
                : 'border border-border bg-card text-muted-foreground hover:bg-muted'
            }`}
          >
            {t(key)}
          </button>
        ))}
      </div>
      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <div className="w-full sm:w-80">
          <SearchBar
            value={search}
            onChange={tab === 'suppliers' ? supplierList.setSearch : contractList.setSearch}
            placeholder={tab === 'suppliers' ? t('searchSuppliers') : t('searchPlaceholder')}
          />
        </div>
        {tab === 'contracts' && (
          <div className="flex gap-2 flex-wrap items-center">
            <button
              type="button"
              onClick={() => contractList.setFilter('status', '')}
              className={`inline-flex h-control-compact items-center rounded-full px-3 text-xs font-medium transition-colors ${
                !statusFilter ? 'bg-primary text-primary-foreground' : 'border border-border bg-card text-muted-foreground hover:bg-muted'
              }`}
            >
              {t('allStatuses')}
            </button>
            {CONTRACT_STATUSES.map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => contractList.setFilter('status', statusFilter === status ? '' : status)}
                className={`inline-flex h-control-compact items-center rounded-full px-3 text-xs font-medium transition-colors ${
                  statusFilter === status ? 'bg-primary text-primary-foreground' : 'border border-border bg-card text-muted-foreground hover:bg-muted'
                }`}
              >
                {statusLabel(status)}
              </button>
            ))}
          </div>
        )}
        <div className="ml-auto text-sm text-gray-500 self-center">
          {tab === 'suppliers' ? t('supplierCount', { count: total }) : t('count', { count: total })}
        </div>
      </div>
      {loading ? <Spinner /> : tab === 'suppliers' ? (
        <DataTable
          columns={supplierColumns}
          data={suppliers}
          visibleColumns={supplierList.params.cols}
          onColumnsChange={supplierList.setCols}
          sortKey={supplierList.params.sort}
          sortDir={supplierList.params.dir}
          onSort={supplierList.setSort}
          columnFilters={supplierList.params.columnFilters}
          onColumnFilter={supplierList.setColumnFilter}
          emptyMessage={search ? t('emptySupplierSearch', { query: search }) : t('emptySuppliers')}
          onRowClick={(row) => navigate(`/suppliers/${row.id}`)}
          pagination={pages > 1 ? { page: supplierList.params.page, pages, total, onPageChange: supplierList.setPage } : undefined}
        />
      ) : (
        <DataTable
          columns={contractColumns}
          data={contracts}
          visibleColumns={contractList.params.cols}
          onColumnsChange={contractList.setCols}
          sortKey={contractList.params.sort}
          sortDir={contractList.params.dir}
          onSort={contractList.setSort}
          columnFilters={contractList.params.columnFilters}
          onColumnFilter={contractList.setColumnFilter}
          emptyMessage={search ? t('emptySearch', { query: search }) : t('emptyContracts')}
          onRowClick={(row) => navigate(`/contracts/${row.id}`)}
          pagination={pages > 1 ? { page: contractList.params.page, pages, total, onPageChange: contractList.setPage } : undefined}
        />
      )}
    </>
  );
}
