/* SPDX-License-Identifier: AGPL-3.0-only */
import { useCallback, useMemo } from 'react';
import { Link } from 'react-router';
import { changes as changesApi } from '@/api/client';
import type { Change } from '@/api/client';
import Badge from '@/components/Badge';
import { type DataColumnDef } from '@/components/DataTable';
import { formatDate } from '@/utils/dateTime';
import { useFieldLabel } from '@/i18n/hooks';
import { useTranslations } from 'use-intl';
import type { TodoScopeConfig } from './todoConfig';
import TodoQueueTab from './TodoQueueTab';
import { DueChip } from './DueChip';

export function ChangesTab({ config }: { config: TodoScopeConfig }) {
  const tTodo = useTranslations('pages.todo');
  const tTable = useTranslations('common.table');
  const fieldLabel = useFieldLabel();

  const columns = useMemo<DataColumnDef<Change>[]>(() => [
    {
      key: 'number',
      label: fieldLabel('number'),
      sortable: true,
      defaultVisible: true,
      render: (c) => (
        <Link to={`/changes/${c.id}`} className="text-primary font-medium hover:text-primary/80" onClick={(e) => e.stopPropagation()}>
          {c.number}
        </Link>
      ),
    },
    { key: 'title', label: fieldLabel('title'), sortable: true, defaultVisible: true, render: (c) => c.title },
    { key: 'status', label: fieldLabel('status'), sortable: true, defaultVisible: true, render: (c) => <Badge value={c.status} /> },
    { key: 'priority', label: fieldLabel('priority'), sortable: true, defaultVisible: true, render: (c) => <span className="capitalize">{c.priority}</span> },
    {
      key: 'scheduled_start',
      label: tTodo('columns.scheduled'),
      sortable: true,
      defaultVisible: true,
      render: (c) => <DueChip value={c.scheduled_start} empty={tTable('emDash')} />,
    },
    {
      key: 'assignment_group_name',
      label: fieldLabel('assignmentGroup'),
      sortable: false,
      defaultVisible: config.scope === 'group',
      render: (c) => c.assignment_group_name || tTable('emDash'),
    },
    { key: 'updated_at', label: fieldLabel('updatedAt'), sortable: true, defaultVisible: true, render: (c) => formatDate(c.updated_at) },
  ], [config.scope, fieldLabel, tTable, tTodo]);

  const load = useCallback(async ({ search, sort, dir, page }: { search: string; sort: string; dir: string; page: number }) => {
    const params: Record<string, string> = { ...config.changeFilter };
    if (search) params.search = search;
    if (sort) {
      params.sort_by = sort === 'scheduled_start' ? 'scheduled_start' : sort;
      params.sort_dir = dir;
    } else {
      params.sort_by = 'scheduled_start';
      params.sort_dir = 'asc';
    }
    const res = await changesApi.list(params, page, 20);
    return { rows: res.changes, pagination: res.pagination };
  }, [config.changeFilter]);

  return (
    <TodoQueueTab
      storageKey={`${config.storageKey}_changes`}
      prefix="ch_"
      defaultCols={['number', 'title', 'status', 'priority', 'scheduled_start', 'updated_at']}
      columns={columns}
      emptyMessage={config.scope === 'me' ? tTodo('emptyChangesMe') : tTodo('emptyChangesGroup')}
      searchPlaceholder={tTodo('searchPlaceholder')}
      load={load}
      rowPath={(c) => `/changes/${c.id}`}
    />
  );
}
