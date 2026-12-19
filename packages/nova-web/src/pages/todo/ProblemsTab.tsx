/* SPDX-License-Identifier: AGPL-3.0-only */
import { useCallback, useMemo } from 'react';
import { Link } from 'react-router';
import { problems as problemsApi } from '@/api/client';
import type { Problem } from '@/api/client';
import Badge from '@/components/Badge';
import { type DataColumnDef } from '@/components/DataTable';
import { formatDate } from '@/utils/dateTime';
import { useFieldLabel } from '@/i18n/hooks';
import { useTranslations } from 'use-intl';
import type { TodoScopeConfig } from './todoConfig';
import TodoQueueTab from './TodoQueueTab';
import { DueChip } from './DueChip';

export function ProblemsTab({ config }: { config: TodoScopeConfig }) {
  const tTodo = useTranslations('pages.todo');
  const tTable = useTranslations('common.table');
  const fieldLabel = useFieldLabel();

  const columns = useMemo<DataColumnDef<Problem>[]>(() => [
    {
      key: 'number',
      label: fieldLabel('number'),
      sortable: true,
      defaultVisible: true,
      render: (p) => (
        <Link to={`/problems/${p.id}`} className="text-primary font-medium hover:text-primary/80" onClick={(e) => e.stopPropagation()}>
          {p.number}
        </Link>
      ),
    },
    { key: 'title', label: fieldLabel('title'), sortable: true, defaultVisible: true, render: (p) => p.title },
    { key: 'status', label: fieldLabel('status'), sortable: true, defaultVisible: true, render: (p) => <Badge value={p.status} /> },
    { key: 'priority', label: fieldLabel('priority'), sortable: true, defaultVisible: true, render: (p) => <span className="capitalize">{p.priority}</span> },
    {
      key: 'sla_due_at',
      label: tTodo('columns.sla'),
      sortable: true,
      defaultVisible: true,
      render: (p) => <DueChip value={p.sla_due_at} empty={tTable('emDash')} />,
    },
    { key: 'updated_at', label: fieldLabel('updatedAt'), sortable: true, defaultVisible: true, render: (p) => formatDate(p.updated_at) },
  ], [fieldLabel, tTable, tTodo]);

  const load = useCallback(async ({ search, sort, dir, page }: { search: string; sort: string; dir: string; page: number }) => {
    const params: Record<string, string> = { ...config.problemFilter };
    if (search) params.search = search;
    if (sort) {
      params.sort_by = sort;
      params.sort_dir = dir;
    } else {
      params.sort_by = 'sla_due_at';
      params.sort_dir = 'asc';
    }
    const res = await problemsApi.list(params, page, 20);
    return { rows: res.problems, pagination: res.pagination };
  }, [config.problemFilter]);

  return (
    <TodoQueueTab
      storageKey={`${config.storageKey}_problems`}
      prefix="pr_"
      defaultCols={['number', 'title', 'status', 'priority', 'sla_due_at', 'updated_at']}
      columns={columns}
      emptyMessage={config.scope === 'me' ? tTodo('emptyProblemsMe') : tTodo('emptyProblemsGroup')}
      searchPlaceholder={tTodo('searchPlaceholder')}
      load={load}
      rowPath={(p) => `/problems/${p.id}`}
    />
  );
}
