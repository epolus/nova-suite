/* SPDX-License-Identifier: AGPL-3.0-only */
import { useCallback, useMemo } from 'react';
import { Link } from 'react-router';
import { improvements as improvementsApi } from '@/api/client';
import type { Improvement } from '@/api/client';
import Badge from '@/components/Badge';
import { type DataColumnDef } from '@/components/DataTable';
import { formatDate } from '@/utils/dateTime';
import { useFieldLabel } from '@/i18n/hooks';
import { useTranslations } from 'use-intl';
import type { TodoScopeConfig } from './todoConfig';
import TodoQueueTab from './TodoQueueTab';

export function ImprovementsTab({ config }: { config: TodoScopeConfig }) {
  const tTodo = useTranslations('pages.todo');
  const fieldLabel = useFieldLabel();

  const columns = useMemo<DataColumnDef<Improvement>[]>(() => [
    {
      key: 'number',
      label: fieldLabel('number'),
      sortable: true,
      defaultVisible: true,
      render: (item) => (
        <Link to={`/improvements/${item.id}`} className="text-primary font-medium hover:text-primary/80" onClick={(e) => e.stopPropagation()}>
          {item.number}
        </Link>
      ),
    },
    { key: 'title', label: fieldLabel('title'), sortable: true, defaultVisible: true, render: (item) => item.title },
    { key: 'status', label: fieldLabel('status'), sortable: true, defaultVisible: true, render: (item) => <Badge value={item.status} /> },
    { key: 'updated_at', label: fieldLabel('updatedAt'), sortable: true, defaultVisible: true, render: (item) => formatDate(item.updated_at) },
  ], [fieldLabel]);

  const load = useCallback(async ({ search, page }: { search: string; sort: string; dir: string; page: number }) => {
    const params: Record<string, string> = { ...config.improvementFilter };
    if (search) params.search = search;
    const res = await improvementsApi.list(params, page, 20);
    return { rows: res.improvements, pagination: res.pagination ?? null };
  }, [config.improvementFilter]);

  return (
    <TodoQueueTab
      storageKey={`${config.storageKey}_improvements`}
      prefix="im_"
      defaultCols={['number', 'title', 'status', 'updated_at']}
      columns={columns}
      emptyMessage={tTodo('emptyImprovements')}
      searchPlaceholder={tTodo('searchPlaceholder')}
      load={load}
      rowPath={(item) => `/improvements/${item.id}`}
    />
  );
}
