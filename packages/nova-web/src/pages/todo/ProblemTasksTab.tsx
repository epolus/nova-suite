/* SPDX-License-Identifier: AGPL-3.0-only */
import { useCallback, useMemo } from 'react';
import { Link } from 'react-router';
import { problems as problemsApi } from '@/api/client';
import type { ProblemTask } from '@/api/client';
import Badge from '@/components/Badge';
import { type DataColumnDef } from '@/components/DataTable';
import { useFieldLabel } from '@/i18n/hooks';
import { useTranslations } from 'use-intl';
import type { TodoScopeConfig } from './todoConfig';
import TodoQueueTab from './TodoQueueTab';
import { DueChip } from './DueChip';

type ProblemTaskRow = ProblemTask & { problem_number?: string; problem_title?: string };

export function ProblemTasksTab({ config }: { config: TodoScopeConfig }) {
  const tTodo = useTranslations('pages.todo');
  const tTable = useTranslations('common.table');
  const fieldLabel = useFieldLabel();

  const columns = useMemo<DataColumnDef<ProblemTaskRow>[]>(() => [
    { key: 'title', label: fieldLabel('title'), sortable: true, defaultVisible: true, render: (t) => t.title },
    {
      key: 'problem_number',
      label: tTodo('columns.problem'),
      sortable: true,
      defaultVisible: true,
      render: (t) => (
        <Link to={`/problems/${t.problem_id}`} className="text-primary font-medium hover:text-primary/80" onClick={(e) => e.stopPropagation()}>
          {t.problem_number || t.problem_id}
        </Link>
      ),
    },
    { key: 'status', label: fieldLabel('status'), sortable: true, defaultVisible: true, render: (t) => <Badge value={t.status} /> },
    {
      key: 'due_date',
      label: tTodo('columns.due'),
      sortable: true,
      defaultVisible: true,
      render: (t) => <DueChip value={t.due_date} empty={tTable('emDash')} />,
    },
    { key: 'assigned_to_name', label: fieldLabel('assignedTo'), sortable: true, defaultVisible: config.scope === 'group', render: (t) => t.assigned_to_name || tTodo('unassigned') },
  ], [config.scope, fieldLabel, tTable, tTodo]);

  const load = useCallback(async ({ search, sort, dir, page }: { search: string; sort: string; dir: string; page: number }) => {
    const params: Record<string, string> = { ...config.problemTaskFilter };
    if (search) params.search = search;
    if (sort) {
      params.sort_by = sort;
      params.sort_dir = dir;
    }
    const res = await problemsApi.taskQueue(params, page, 20);
    return { rows: res.tasks, pagination: res.pagination };
  }, [config.problemTaskFilter]);

  return (
    <TodoQueueTab
      storageKey={`${config.storageKey}_problem_tasks`}
      prefix="pt_"
      defaultCols={['title', 'problem_number', 'status', 'due_date']}
      columns={columns}
      emptyMessage={config.scope === 'me' ? tTodo('emptyProblemTasksMe') : tTodo('emptyProblemTasksGroup')}
      searchPlaceholder={tTodo('searchPlaceholder')}
      load={load}
      rowPath={(t) => `/problems/${t.problem_id}`}
    />
  );
}
