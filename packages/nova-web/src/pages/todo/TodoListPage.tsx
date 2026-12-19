/* SPDX-License-Identifier: AGPL-3.0-only */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslations } from 'use-intl';
import { todo as todoApi, type TodoSummary } from '@/api/client';
import PageHeader from '@/components/PageHeader';
import RequestTasksTab from '@/components/RequestTasksTab';
import EmptyState from '@/components/EmptyState';
import ChangeTasksPage from '@/pages/changes/ChangeTasksPage';
import { useAuth } from '@/context/AuthContext';
import { canAccessImprovements, canReadReleases, hasChangeRole, hasProblemRole } from '@/utils/roles';
import type { TodoScopeConfig, TodoTabKey } from './todoConfig';
import { IncidentsTab } from './IncidentsTab';
import { ChangesTab } from './ChangesTab';
import { ApprovalsTab } from './ApprovalsTab';
import { ProblemsTab } from './ProblemsTab';
import { ProblemTasksTab } from './ProblemTasksTab';
import { MajorIncidentsTab } from './MajorIncidentsTab';
import { ImprovementsTab } from './ImprovementsTab';
import { ReleasesTab } from './ReleasesTab';

const COUNT_KEY: Record<TodoTabKey, keyof TodoSummary> = {
  incidents: 'incidents',
  tasks: 'request_tasks',
  changes: 'changes',
  changeTasks: 'change_tasks',
  approvals: 'approvals',
  problems: 'problems',
  problemTasks: 'problem_tasks',
  majorIncidents: 'major_incidents',
  improvements: 'improvements',
  releases: 'releases',
};

export default function TodoListPage({ config }: { config: TodoScopeConfig }) {
  const tTodo = useTranslations('pages.todo');
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [summary, setSummary] = useState<TodoSummary | null>(null);

  const tabs = useMemo(() => {
    const next: TodoTabKey[] = ['incidents', 'tasks'];
    if (hasChangeRole(user?.roles)) next.push('changes', 'changeTasks');
    next.push('approvals');
    if (hasProblemRole(user?.roles)) next.push('problems', 'problemTasks');
    next.push('majorIncidents');
    if (config.scope === 'me' && canAccessImprovements(user?.roles)) next.push('improvements');
    if (config.scope === 'me' && canReadReleases(user?.roles)) next.push('releases');
    return next;
  }, [config.scope, user?.roles]);

  const requestedTab = searchParams.get('tab') as TodoTabKey | null;
  const activeTab = requestedTab && tabs.includes(requestedTab) ? requestedTab : 'incidents';

  useEffect(() => {
    if (requestedTab && !tabs.includes(requestedTab)) {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.delete('tab');
        return next;
      }, { replace: true });
    }
  }, [requestedTab, setSearchParams, tabs]);

  const refreshSummary = useCallback(() => {
    todoApi.summary(config.scope).then(setSummary).catch(() => {});
  }, [config.scope]);

  useEffect(() => {
    refreshSummary();
    const id = window.setInterval(refreshSummary, 60_000);
    return () => window.clearInterval(id);
  }, [refreshSummary]);

  const pageTitle = config.scope === 'me' ? tTodo('title') : tTodo('groupsTitle');
  const pageDescription = config.scope === 'me' ? tTodo('description') : tTodo('groupsDescription');

  const setTab = (tab: TodoTabKey) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (tab === 'incidents') next.delete('tab');
      else next.set('tab', tab);
      return next;
    }, { replace: true });
  };

  const tabLabels: Record<TodoTabKey, string> = {
    incidents: tTodo('tabs.incidents'),
    tasks: tTodo('tabs.requestTasks'),
    changes: tTodo('tabs.changes'),
    changeTasks: tTodo('tabs.changeTasks'),
    approvals: tTodo('tabs.approvals'),
    problems: tTodo('tabs.problems'),
    problemTasks: tTodo('tabs.problemTasks'),
    majorIncidents: tTodo('tabs.majorIncidents'),
    improvements: tTodo('tabs.improvements'),
    releases: tTodo('tabs.releases'),
  };

  return (
    <>
      <PageHeader title={pageTitle} description={pageDescription} />

      {summary && summary.total === 0 && (
        <div className="mb-6">
          <EmptyState title={tTodo('allCaughtUp')} description={tTodo('allCaughtUpHint')} />
        </div>
      )}

      <div className="flex gap-1 border-b border-gray-200 mb-6 overflow-x-auto">
        {tabs.map((tab) => {
          const count = summary ? Number(summary[COUNT_KEY[tab]] ?? 0) : null;
          return (
            <button
              key={tab}
              onClick={() => setTab(tab)}
              className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                activeTab === tab
                  ? 'border-primary text-primary'
                  : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
              }`}
            >
              {tabLabels[tab]}
              {count != null && (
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

      {activeTab === 'incidents' && <IncidentsTab config={config} onChanged={refreshSummary} />}
      {activeTab === 'tasks' && (
        <RequestTasksTab
          filter={config.requestTaskFilter}
          storageKey={`${config.storageKey}_request_tasks`}
          onChanged={refreshSummary}
        />
      )}
      {activeTab === 'changes' && <ChangesTab config={config} />}
      {activeTab === 'changeTasks' && (
        <ChangeTasksPage
          embedded
          lockedScope={config.scope === 'group' ? 'my_groups' : 'assigned_to_me'}
          storageKey={`${config.storageKey}_change_tasks`}
          onChanged={refreshSummary}
        />
      )}
      {activeTab === 'approvals' && <ApprovalsTab config={config} onChanged={refreshSummary} />}
      {activeTab === 'problems' && <ProblemsTab config={config} />}
      {activeTab === 'problemTasks' && <ProblemTasksTab config={config} />}
      {activeTab === 'majorIncidents' && <MajorIncidentsTab config={config} />}
      {activeTab === 'improvements' && <ImprovementsTab config={config} />}
      {activeTab === 'releases' && <ReleasesTab config={config} />}
    </>
  );
}
