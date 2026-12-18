/* SPDX-License-Identifier: AGPL-3.0-only */
import { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router';
import { useTranslations } from 'use-intl';
import { admin, type AssignmentGroupItem } from '../../api/client';
import PageHeader from '../../components/PageHeader';
import Spinner from '../../components/Spinner';
import SearchBar from '../../components/SearchBar';
import DataTable, { type DataColumnDef } from '../../components/DataTable';
import { useListParams } from '../../hooks/useListParams';

const DEFAULT_COLS = ['name', 'manager_name', 'member_count', 'processes', 'cost_center_name', '_status'];

function buildColumns(
  tFields: ReturnType<typeof useTranslations<'common.fields'>>,
  tTable: ReturnType<typeof useTranslations<'common.table'>>,
  tStates: ReturnType<typeof useTranslations<'common.states'>>,
): DataColumnDef<AssignmentGroupItem>[] {
  return [
    {
      key: 'name',
      label: tFields('name'),
      sortable: true,
      defaultVisible: true,
      render: (ag) => <span className="font-medium text-gray-900">{ag.name}</span>,
    },
    {
      key: 'description',
      label: tFields('description'),
      sortable: true,
      defaultVisible: false,
      className: 'max-w-xs truncate',
      render: (ag) => <span className="text-gray-500">{ag.description || tTable('emDash')}</span>,
    },
    {
      key: 'manager_name',
      label: tFields('manager'),
      sortable: true,
      defaultVisible: true,
      render: (ag) => <span className="text-gray-700">{ag.manager_name || tTable('emDash')}</span>,
    },
    {
      key: 'member_count',
      label: tFields('members'),
      sortable: true,
      defaultVisible: true,
      render: (ag) => <span className="text-gray-600">{ag.member_count}</span>,
    },
    {
      key: 'processes',
      label: tFields('processes'),
      sortable: false,
      defaultVisible: true,
      render: (ag) => (
        <div className="flex flex-wrap gap-1">
          {ag.processes.length > 0
            ? ag.processes.map((p) => (
                <span
                  key={p.id}
                  className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-blue-100 text-blue-800"
                >
                  {p.name}
                </span>
              ))
            : <span className="text-gray-400">{tTable('emDash')}</span>}
        </div>
      ),
    },
    {
      key: 'cost_center_name',
      label: tFields('costCenter'),
      sortable: true,
      defaultVisible: true,
      render: (ag) =>
        ag.cost_center_name ? (
          <span className="text-gray-600">
            {ag.cost_center_code} — {ag.cost_center_name}
          </span>
        ) : (
          <span className="text-gray-400">{tTable('emDash')}</span>
        ),
    },
    {
      key: 'parent_group_name',
      label: tFields('parentGroup'),
      sortable: true,
      defaultVisible: false,
      render: (ag) => <span className="text-gray-600">{ag.parent_group_name || tTable('emDash')}</span>,
    },
    {
      key: '_status',
      label: tFields('status'),
      sortable: true,
      defaultVisible: true,
      render: (ag) =>
        ag.is_active ? (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-green-700">
            <span className="w-1.5 h-1.5 rounded-full bg-green-500" />
            {tStates('active')}
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-gray-400">
            <span className="w-1.5 h-1.5 rounded-full bg-gray-300" />
            {tStates('inactive')}
          </span>
        ),
    },
  ];
}

export default function AssignmentGroupsPage() {
  const tPage = useTranslations('pages.admin.assignmentGroupsPage');
  const tFields = useTranslations('common.fields');
  const tTable = useTranslations('common.table');
  const tStates = useTranslations('common.states');
  const { params, setSearch, setSort, setCols, setFilter, setColumnFilter } = useListParams({
    defaultCols: DEFAULT_COLS,
    filterKeys: ['active'],
    storageKey: 'admin_groups',
  });

  const navigate = useNavigate();
  const [items, setItems] = useState<AssignmentGroupItem[]>([]);
  const [loading, setLoading] = useState(true);
  const activeFilter = params.filters.active || 'all';

  const load = useCallback(() => {
    admin.assignmentGroups()
      .then((agRes) => {
        setItems(agRes.assignment_groups);
      })
      .catch((err) => {
        console.error('Failed to load:', err);
      })
      .finally(() => {
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    let list = items;
    if (activeFilter === 'active') list = list.filter((i) => i.is_active);
    else if (activeFilter === 'inactive') list = list.filter((i) => !i.is_active);
    if (params.search) {
      const q = params.search.toLowerCase();
      list = list.filter(
        (ag) =>
          ag.name.toLowerCase().includes(q) ||
          (ag.description?.toLowerCase().includes(q) ?? false) ||
          (ag.manager_name?.toLowerCase().includes(q) ?? false),
      );
    }
    for (const [col, val] of Object.entries(params.columnFilters)) {
      if (!val) continue;
      const lower = val.toLowerCase();
      list = list.filter((item) => {
        if (col === '_status') return (item.is_active ? 'active' : 'inactive').startsWith(lower);
        const raw = (item as unknown as Record<string, unknown>)[col];
        return raw != null && String(raw).toLowerCase().startsWith(lower);
      });
    }
    return list;
  }, [items, activeFilter, params.search, params.columnFilters]);

  const sorted = useMemo(() => {
    if (!params.sort) return filtered;
    return [...filtered].sort((a, b) => {
      const key = params.sort;
      let aVal: unknown;
      let bVal: unknown;
      if (key === '_status') {
        aVal = a.is_active ? 0 : 1;
        bVal = b.is_active ? 0 : 1;
      } else {
        aVal = (a as unknown as Record<string, unknown>)[key];
        bVal = (b as unknown as Record<string, unknown>)[key];
      }
      if (aVal == null && bVal == null) return 0;
      if (aVal == null) return -1;
      if (bVal == null) return 1;
      if (typeof aVal === 'number' && typeof bVal === 'number') {
        return params.dir === 'desc' ? bVal - aVal : aVal - bVal;
      }
      const cmp = String(aVal).localeCompare(String(bVal), undefined, { sensitivity: 'base' });
      return params.dir === 'desc' ? -cmp : cmp;
    });
  }, [filtered, params.sort, params.dir]);

  const getListParams = useCallback((): Record<string, string> => {
    const lp: Record<string, string> = {};
    if (activeFilter && activeFilter !== 'all') lp.active = activeFilter;
    if (params.search) lp.search = params.search;
    if (params.sort) {
      lp.sort_by = params.sort;
      lp.sort_dir = params.dir;
    }
    for (const [col, val] of Object.entries(params.columnFilters)) {
      if (val) lp[`cf.${col}`] = val;
    }
    return lp;
  }, [activeFilter, params.search, params.sort, params.dir, params.columnFilters]);

  const columns = useMemo(
    () => buildColumns(tFields, tTable, tStates),
    [tFields, tStates, tTable],
  );

  if (loading) return <Spinner />;

  return (
    <>
      <PageHeader
        title={tPage('title')}
        description={tPage('description')}
        action={
          <button
            onClick={() => navigate('/admin/assignment-groups/new', { state: { listParams: getListParams() } })}
            className="px-4 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors"
          >
            {tPage('newGroup')}
          </button>
        }
      />

      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <div className="w-full sm:w-80">
          <SearchBar value={params.search} onChange={setSearch} placeholder={tPage('searchPlaceholder')} />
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
          {tPage('count', { count: sorted.length })}
        </div>
      </div>

      <DataTable
        columns={columns}
        data={sorted}
        visibleColumns={params.cols}
        onColumnsChange={setCols}
        sortKey={params.sort}
        sortDir={params.dir}
        onSort={setSort}
        columnFilters={params.columnFilters}
        onColumnFilter={setColumnFilter}
        emptyMessage={params.search ? tPage('emptySearch', { query: params.search }) : tPage('empty')}
        onRowClick={(item) => navigate(`/admin/assignment-groups/${item.id}`, { state: { listParams: getListParams() } })}
      />
    </>
  );
}
