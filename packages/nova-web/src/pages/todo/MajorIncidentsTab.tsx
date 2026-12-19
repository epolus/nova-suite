/* SPDX-License-Identifier: AGPL-3.0-only */
import { useCallback, useMemo } from 'react';
import { Link } from 'react-router';
import { majorIncidents as majorIncidentsApi } from '@/api/client';
import Badge from '@/components/Badge';
import { type DataColumnDef } from '@/components/DataTable';
import { formatDate } from '@/utils/dateTime';
import { useFieldLabel } from '@/i18n/hooks';
import { useTranslations } from 'use-intl';
import type { TodoScopeConfig } from './todoConfig';
import TodoQueueTab from './TodoQueueTab';

type MajorIncidentRow = {
  id: string;
  number: string;
  title: string;
  status: string;
  priority: number;
  declared_major_at: string | null;
};

export function MajorIncidentsTab({ config }: { config: TodoScopeConfig }) {
  const tTodo = useTranslations('pages.todo');
  const fieldLabel = useFieldLabel();

  const columns = useMemo<DataColumnDef<MajorIncidentRow>[]>(() => [
    {
      key: 'number',
      label: fieldLabel('number'),
      sortable: true,
      defaultVisible: true,
      render: (mi) => (
        <Link to={`/major-incidents/${mi.id}`} className="text-primary font-medium hover:text-primary/80" onClick={(e) => e.stopPropagation()}>
          {mi.number}
        </Link>
      ),
    },
    { key: 'title', label: fieldLabel('title'), sortable: true, defaultVisible: true, render: (mi) => mi.title },
    { key: 'status', label: fieldLabel('status'), sortable: true, defaultVisible: true, render: (mi) => <Badge value={mi.status} /> },
    { key: 'priority', label: fieldLabel('priority'), sortable: true, defaultVisible: true, render: (mi) => String(mi.priority) },
    { key: 'declared_major_at', label: tTodo('columns.declared'), sortable: true, defaultVisible: true, render: (mi) => mi.declared_major_at ? formatDate(mi.declared_major_at) : '—' },
  ], [fieldLabel, tTodo]);

  const load = useCallback(async ({ search, sort, dir, page }: { search: string; sort: string; dir: string; page: number }) => {
    const params: Record<string, string> = { ...config.majorIncidentFilter };
    if (search) params.search = search;
    if (sort) {
      params.sort_by = sort;
      params.sort_dir = dir;
    }
    const res = await majorIncidentsApi.list(params, page, 20);
    const rows = (res.major_incidents as MajorIncidentRow[]);
    const total = res.total;
    return {
      rows,
      pagination: { page, limit: 20, total, pages: Math.ceil(total / 20) || 1 },
    };
  }, [config.majorIncidentFilter]);

  return (
    <TodoQueueTab
      storageKey={`${config.storageKey}_major_incidents`}
      prefix="mi_"
      defaultCols={['number', 'title', 'status', 'priority', 'declared_major_at']}
      columns={columns}
      emptyMessage={config.scope === 'me' ? tTodo('emptyMajorMe') : tTodo('emptyMajorGroup')}
      searchPlaceholder={tTodo('searchPlaceholder')}
      load={load}
      rowPath={(mi) => `/major-incidents/${mi.id}`}
    />
  );
}
