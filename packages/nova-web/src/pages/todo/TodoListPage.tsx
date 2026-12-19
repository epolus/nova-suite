/* SPDX-License-Identifier: AGPL-3.0-only */
import { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslations } from 'use-intl';
import { changes as changesApi, incidents as incidentsApi, requests as requestsApi } from '@/api/client';
import PageHeader from '@/components/PageHeader';
import RequestTasksTab from '@/components/RequestTasksTab';
import ChangeTasksPage from '@/pages/changes/ChangeTasksPage';
import type { TodoScopeConfig } from './todoConfig';
import { IncidentsTab } from './IncidentsTab';

const TAB_KEYS = ['incidents', 'tasks', 'changeTasks'] as const;

export default function TodoListPage({ config }: { config: TodoScopeConfig }) {
  const tTodo = useTranslations('pages.todo');
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = searchParams.get('tab') || 'incidents';

  const [taskCount, setTaskCount] = useState<number | null>(null);
  const [changeTaskCount, setChangeTaskCount] = useState<number | null>(null);
  const [incidentCount, setIncidentCount] = useState<number | null>(null);

  const pageTitle = config.scope === 'me' ? tTodo('title') : tTodo('groupsTitle');
  const pageDescription = config.scope === 'me' ? tTodo('description') : tTodo('groupsDescription');

  useEffect(() => {
    requestsApi.taskQueue(config.incidentFilter, 1, 1).then((res) =>
      setTaskCount(res.pagination.total),
    ).catch(() => {});
    incidentsApi.list(config.incidentFilter, 1, 1).then((res) =>
      setIncidentCount(res.pagination.total),
    ).catch(() => {});
    const changeTaskFilter: Record<string, string> = config.scope === 'group'
      ? { my_groups: 'true' }
      : { assigned_to_me: 'true' };
    changesApi.taskQueue(changeTaskFilter, 1, 1).then((res) =>
      setChangeTaskCount(res.pagination.total),
    ).catch(() => {});
  }, [config.incidentFilter, config.scope]);

  const setTab = (tab: string) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (tab === 'incidents') next.delete('tab');
      else next.set('tab', tab);
      return next;
    }, { replace: true });
  };

  const tabLabels: Record<(typeof TAB_KEYS)[number], string> = {
    incidents: tTodo('tabs.incidents'),
    tasks: tTodo('tabs.requestTasks'),
    changeTasks: tTodo('tabs.changeTasks'),
  };

  return (
    <>
      <PageHeader title={pageTitle} description={pageDescription} />

      <div className="flex gap-1 border-b border-gray-200 mb-6">
        {TAB_KEYS.map((tab) => {
          const count = tab === 'incidents' ? incidentCount : tab === 'tasks' ? taskCount : changeTaskCount;
          return (
            <button
              key={tab}
              onClick={() => setTab(tab)}
              className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
                activeTab === tab
                  ? 'border-primary text-primary'
                  : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
              }`}
            >
              {tabLabels[tab]}
              {count != null && count > 0 && (
                <span className={`ml-2 text-xs px-1.5 py-0.5 rounded-full ${
                  activeTab === tab ? 'bg-primary/15 text-primary' : 'bg-gray-100 text-gray-600'
                }`}>
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {activeTab === 'incidents' && <IncidentsTab config={config} />}
      {activeTab === 'tasks' && <RequestTasksTab filterKey={config.taskFilterKey} />}
      {activeTab === 'changeTasks' && (
        <ChangeTasksPage
          embedded
          lockedScope={config.scope === 'group' ? 'my_groups' : 'assigned_to_me'}
        />
      )}
    </>
  );
}
