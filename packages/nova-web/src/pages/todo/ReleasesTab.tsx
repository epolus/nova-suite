/* SPDX-License-Identifier: AGPL-3.0-only */
import { useCallback, useMemo } from 'react';
import { Link } from 'react-router';
import { releases as releasesApi } from '@/api/client';
import type { Release } from '@/api/client';
import Badge from '@/components/Badge';
import { type DataColumnDef } from '@/components/DataTable';
import { useFieldLabel } from '@/i18n/hooks';
import { useTranslations } from 'use-intl';
import type { TodoScopeConfig } from './todoConfig';
import TodoQueueTab from './TodoQueueTab';
import { DueChip } from './DueChip';

export function ReleasesTab({ config }: { config: TodoScopeConfig }) {
  const tTodo = useTranslations('pages.todo');
  const tTable = useTranslations('common.table');
  const fieldLabel = useFieldLabel();

  const columns = useMemo<DataColumnDef<Release>[]>(() => [
    {
      key: 'number',
      label: fieldLabel('number'),
      sortable: true,
      defaultVisible: true,
      render: (item) => (
        <Link to={`/releases/${item.id}`} className="text-primary font-medium hover:text-primary/80" onClick={(e) => e.stopPropagation()}>
          {item.number}
        </Link>
      ),
    },
    { key: 'title', label: fieldLabel('title'), sortable: true, defaultVisible: true, render: (item) => item.title },
    { key: 'status', label: fieldLabel('status'), sortable: true, defaultVisible: true, render: (item) => <Badge value={item.status} /> },
    {
      key: 'planned_start',
      label: tTodo('columns.scheduled'),
      sortable: true,
      defaultVisible: true,
      render: (item) => <DueChip value={item.planned_start} empty={tTable('emDash')} />,
    },
  ], [fieldLabel, tTable, tTodo]);

  const load = useCallback(async ({ search, page }: { search: string; sort: string; dir: string; page: number }) => {
    const params: Record<string, string> = { ...config.releaseFilter };
    if (search) params.search = search;
    const res = await releasesApi.list(params, page, 20);
    return { rows: res.releases, pagination: res.pagination ?? null };
  }, [config.releaseFilter]);

  return (
    <TodoQueueTab
      storageKey={`${config.storageKey}_releases`}
      prefix="rl_"
      defaultCols={['number', 'title', 'status', 'planned_start']}
      columns={columns}
      emptyMessage={tTodo('emptyReleases')}
      searchPlaceholder={tTodo('searchPlaceholder')}
      load={load}
      rowPath={(item) => `/releases/${item.id}`}
    />
  );
}
