/* SPDX-License-Identifier: AGPL-3.0-only */
import { useState, type Dispatch, type SetStateAction } from 'react';
import { Link } from 'react-router';
import type { AssignmentGroupItem, KnownError, ProblemChangeLink, ProblemIncidentLink, ProblemTask } from '@/api/client';
import Card from '../../components/Card';
import UserDateInput from '../../components/UserDateInput';
import WorkLogsCard from '../../components/WorkLogsCard';
import { Button } from '../../components/ui/button';
import { useStatusLabel } from '@/i18n/hooks';
import { useTranslations } from 'use-intl';

export type TaskFormState = {
  title: string;
  description: string;
  task_type: string;
  status: string;
  assigned_to: string;
  assignment_group_id: string;
  due_date: string;
  cause_notes: string;
  workaround: string;
  proposed_fix: string;
};

export type KnownErrorFormState = {
  title: string;
  symptoms: string;
  workaround: string;
  root_cause: string;
  permanent_fix_eta: string;
  tags: string;
  severity: string;
  is_active: boolean;
  kb_article_id: string;
  kb_article_label: string;
};

export type KbArticleSearchResult = { id: string; number: string; title: string };

type IncidentSearchResult = { id: string; number: string; title: string; status: string };

export function ProblemIncidentsPanel({
  incidentSearch,
  setIncidentSearch,
  incidentResults,
  linkedIncidents,
  linkIncident,
  unlinkIncident,
  inputCls,
}: {
  incidentSearch: string;
  setIncidentSearch: Dispatch<SetStateAction<string>>;
  incidentResults: IncidentSearchResult[];
  linkedIncidents: ProblemIncidentLink[];
  linkIncident: (incidentId: string) => void;
  unlinkIncident: (incidentId: string) => void;
  inputCls: string;
}) {
  const tProblems = useTranslations('pages.problems');
  const tActions = useTranslations('common.actions');
  return (
    <Card>
      <h3 className="font-semibold text-gray-900 mb-4">{tProblems('linkedIncidents')}</h3>
      <input
        value={incidentSearch}
        onChange={(e) => setIncidentSearch(e.target.value)}
        placeholder={tProblems('searchIncidentsPlaceholder')}
        className={`${inputCls} mb-3`}
      />
      {incidentResults.length > 0 && (
        <div className="space-y-1 mb-3 max-h-40 overflow-y-auto">
          {incidentResults.map((inc) => (
            <button key={inc.id} onClick={() => linkIncident(inc.id)} className="w-full text-left p-2 rounded-lg border border-gray-200 hover:bg-gray-50 transition-colors">
              <span className="text-xs text-gray-500">{inc.number}</span>
              <p className="text-sm text-gray-900">{inc.title}</p>
            </button>
          ))}
        </div>
      )}
      <div className="space-y-2">
        {linkedIncidents.map((li) => (
          <div key={li.incident_id} className="flex items-center gap-3 p-2.5 rounded-lg bg-gray-50">
            <span className="text-sm font-medium text-primary shrink-0">{li.incident_number}</span>
            <span className="text-sm text-gray-800 flex-1 min-w-0 truncate">{li.incident_title}</span>
            <span className="text-xs text-gray-500 shrink-0">{li.relationship_type}</span>
            <Button variant="ghost" size="sm" onClick={() => unlinkIncident(li.incident_id)} className="text-red-500 hover:text-red-700 hover:bg-red-50 shrink-0">{tActions('remove')}</Button>
          </div>
        ))}
        {linkedIncidents.length === 0 && <p className="text-sm text-gray-400 text-center py-4">{tProblems('noLinkedIncidents')}</p>}
      </div>
    </Card>
  );
}

export function ProblemTasksPanel({
  taskForm,
  setTaskForm,
  createTask,
  tasks,
  groups,
  updateTask,
  updateTaskStatus,
  copyTaskAnalysis,
  removeTask,
  inputCls,
  selectCls,
  textareaCls,
}: {
  taskForm: TaskFormState;
  setTaskForm: Dispatch<SetStateAction<TaskFormState>>;
  createTask: () => void;
  tasks: ProblemTask[];
  groups: AssignmentGroupItem[];
  updateTask: (task: ProblemTask, data: Partial<ProblemTask>) => void;
  updateTaskStatus: (task: ProblemTask, status: ProblemTask['status']) => void;
  copyTaskAnalysis: (taskId: string) => void;
  removeTask: (taskId: string) => void;
  inputCls: string;
  selectCls: string;
  textareaCls: string;
}) {
  const tProblems = useTranslations('pages.problems');
  const tActions = useTranslations('common.actions');
  const [expandedTaskId, setExpandedTaskId] = useState<string | null>(null);
  const taskTypeLabel = (t: string) => tProblems(`taskTypes.${t}` as 'taskTypes.investigate');
  const taskStatusLabel = (s: string) => {
    const key = s === 'in_progress' ? 'inProgress' : s;
    return tProblems(`taskStatuses.${key}` as 'taskStatuses.pending');
  };
  const selectedGroup = groups.find((group) => group.id === taskForm.assignment_group_id);
  const members = selectedGroup?.members || [];
  return (
    <Card>
      <h3 className="font-semibold text-gray-900 mb-4">{tProblems('problemTasks')}</h3>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-3 bg-gray-50 rounded-lg mb-4">
        <input value={taskForm.title} onChange={(e) => setTaskForm((p) => ({ ...p, title: e.target.value }))} placeholder={tProblems('taskTitle')} className={inputCls} />
        <select value={taskForm.task_type} onChange={(e) => setTaskForm((p) => ({ ...p, task_type: e.target.value }))} className={selectCls}>
          {['rca', 'general', 'investigate', 'analyze', 'test', 'document'].map((t) => <option key={t} value={t}>{taskTypeLabel(t)}</option>)}
        </select>
        <select value={taskForm.assignment_group_id} onChange={(e) => setTaskForm((p) => ({ ...p, assignment_group_id: e.target.value, assigned_to: '' }))} className={selectCls}>
          <option value="">{tProblems('selectAssignmentGroup')}</option>
          {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
        </select>
        <select value={taskForm.assigned_to} onChange={(e) => setTaskForm((p) => ({ ...p, assigned_to: e.target.value }))} className={selectCls}>
          <option value="">{tProblems('unassigned')}</option>
          {members.map((member) => <option key={member.id} value={member.id}>{member.display_name}</option>)}
        </select>
        <textarea value={taskForm.description} onChange={(e) => setTaskForm((p) => ({ ...p, description: e.target.value }))} placeholder={tProblems('descriptionOptional')} className={`${textareaCls} md:col-span-2`} rows={2} />
        {(taskForm.task_type === 'rca' || taskForm.task_type === 'analyze') && (
          <>
            <textarea value={taskForm.cause_notes} onChange={(e) => setTaskForm((p) => ({ ...p, cause_notes: e.target.value }))} placeholder={tProblems('causeNotes')} className={textareaCls} rows={2} />
            <textarea value={taskForm.workaround} onChange={(e) => setTaskForm((p) => ({ ...p, workaround: e.target.value }))} placeholder={tProblems('workaround')} className={textareaCls} rows={2} />
            <textarea value={taskForm.proposed_fix} onChange={(e) => setTaskForm((p) => ({ ...p, proposed_fix: e.target.value }))} placeholder={tProblems('proposedFix')} className={`${textareaCls} md:col-span-2`} rows={2} />
          </>
        )}
        <div className="md:col-span-2 flex justify-end">
          <Button onClick={createTask} disabled={!taskForm.title.trim()}>{tProblems('addTask')}</Button>
        </div>
      </div>
      <div className="space-y-2">
        {tasks.map((task) => {
          const expanded = expandedTaskId === task.id;
          const taskGroup = groups.find((group) => group.id === task.assignment_group_id);
          return (
            <div key={task.id} className="rounded-lg bg-gray-50 p-2.5 space-y-3">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setExpandedTaskId(expanded ? null : task.id)}
                  className="flex-1 min-w-0 text-left"
                >
                  <p className="text-sm text-gray-900">{task.title}</p>
                  <p className="text-xs text-gray-500">
                    {taskTypeLabel(task.task_type || 'investigate')} · {task.assigned_to_name || tProblems('unassigned')}
                    {task.assignment_group_name ? ` · ${task.assignment_group_name}` : ''}
                    {' · '}
                    {expanded ? tProblems('hideWorkLogs') : tProblems('showWorkLogs')}
                  </p>
                </button>
                <select value={task.status} onChange={(e) => updateTaskStatus(task, e.target.value as ProblemTask['status'])} className="px-2 py-1 border border-gray-200 rounded-lg text-xs bg-white">
                  {['pending', 'in_progress', 'blocked', 'completed'].map((s) => <option key={s} value={s}>{taskStatusLabel(s)}</option>)}
                </select>
                <Button variant="ghost" size="sm" onClick={() => removeTask(task.id)} className="text-red-500 hover:text-red-700 hover:bg-red-50">{tActions('delete')}</Button>
              </div>
              {expanded && (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <select
                      value={task.assignment_group_id || ''}
                      onChange={(e) => updateTask(task, { assignment_group_id: e.target.value || null, assigned_to: null })}
                      className={selectCls}
                    >
                      <option value="">{tProblems('selectAssignmentGroup')}</option>
                      {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                    </select>
                    <select
                      value={task.assigned_to || ''}
                      onChange={(e) => updateTask(task, { assigned_to: e.target.value || null })}
                      className={selectCls}
                    >
                      <option value="">{tProblems('unassigned')}</option>
                      {(taskGroup?.members || []).map((member) => <option key={member.id} value={member.id}>{member.display_name}</option>)}
                    </select>
                    <textarea defaultValue={task.cause_notes || ''} onBlur={(e) => updateTask(task, { cause_notes: e.target.value || null })} placeholder={tProblems('causeNotes')} className={textareaCls} rows={2} />
                    <textarea defaultValue={task.workaround || ''} onBlur={(e) => updateTask(task, { workaround: e.target.value || null })} placeholder={tProblems('workaround')} className={textareaCls} rows={2} />
                    <textarea defaultValue={task.proposed_fix || ''} onBlur={(e) => updateTask(task, { proposed_fix: e.target.value || null })} placeholder={tProblems('proposedFix')} className={`${textareaCls} md:col-span-2`} rows={2} />
                  </div>
                  <Button size="sm" variant="outline" onClick={() => copyTaskAnalysis(task.id)}>{tProblems('copyAnalysis')}</Button>
                  <WorkLogsCard entityType="problem_task" entityId={task.id} />
                </div>
              )}
            </div>
          );
        })}
        {tasks.length === 0 && <p className="text-sm text-gray-400 text-center py-4">{tProblems('noTasks')}</p>}
      </div>
    </Card>
  );
}

export function ProblemChangesPanel({
  changes,
  createChange,
}: {
  changes: ProblemChangeLink[];
  createChange: (kind: 'normal' | 'emergency') => void;
}) {
  const tProblems = useTranslations('pages.problems');
  return (
    <Card>
      <div className="flex items-center justify-between gap-3 mb-4">
        <h3 className="font-semibold text-gray-900">{tProblems('relatedChanges')}</h3>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => createChange('normal')}>{tProblems('createChange')}</Button>
          <Button size="sm" variant="outline" onClick={() => createChange('emergency')}>{tProblems('createEmergencyChange')}</Button>
        </div>
      </div>
      <div className="space-y-2">
        {changes.map((change) => (
          <Link key={change.id} to={`/changes/${change.id}`} className="flex items-center gap-3 p-2.5 rounded-lg bg-gray-50 hover:bg-gray-100">
            <span className="text-sm font-medium text-primary shrink-0">{change.number}</span>
            <span className="text-sm text-gray-800 flex-1 min-w-0 truncate">{change.title}</span>
            <span className="text-xs text-gray-500 shrink-0">{change.status}</span>
          </Link>
        ))}
        {changes.length === 0 && <p className="text-sm text-gray-400 text-center py-4">{tProblems('noRelatedChanges')}</p>}
      </div>
    </Card>
  );
}

export function ProblemKnownErrorsPanel({
  keForm,
  setKeForm,
  createKnownError,
  knownErrors,
  toggleKnownError,
  kbSearch,
  setKbSearch,
  kbResults,
  selectKbArticle,
  clearKbArticle,
  linkKbArticle,
  unlinkKbArticle,
  createKbFromKnownError,
  linkingKeId,
  setLinkingKeId,
  linkKbSearch,
  setLinkKbSearch,
  linkKbResults,
  inputCls,
  selectCls,
  textareaCls,
}: {
  keForm: KnownErrorFormState;
  setKeForm: Dispatch<SetStateAction<KnownErrorFormState>>;
  createKnownError: () => void;
  knownErrors: KnownError[];
  toggleKnownError: (ke: KnownError) => void;
  kbSearch: string;
  setKbSearch: Dispatch<SetStateAction<string>>;
  kbResults: KbArticleSearchResult[];
  selectKbArticle: (article: KbArticleSearchResult) => void;
  clearKbArticle: () => void;
  linkKbArticle: (ke: KnownError, articleId: string) => void;
  unlinkKbArticle: (ke: KnownError) => void;
  createKbFromKnownError: (ke: KnownError) => void;
  linkingKeId: string | null;
  setLinkingKeId: Dispatch<SetStateAction<string | null>>;
  linkKbSearch: string;
  setLinkKbSearch: Dispatch<SetStateAction<string>>;
  linkKbResults: KbArticleSearchResult[];
  inputCls: string;
  selectCls: string;
  textareaCls: string;
}) {
  const tProblems = useTranslations('pages.problems');
  const tStates = useTranslations('common.states');
  const tActions = useTranslations('common.actions');
  const statusLabel = useStatusLabel();
  return (
    <Card>
      <h3 className="font-semibold text-gray-900 mb-4">{tProblems('knownErrorsTitle')}</h3>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-3 bg-gray-50 rounded-lg mb-4">
        <input value={keForm.title} onChange={(e) => setKeForm((p) => ({ ...p, title: e.target.value }))} placeholder={tProblems('knownErrorTitle')} className={inputCls} />
        <input value={keForm.tags} onChange={(e) => setKeForm((p) => ({ ...p, tags: e.target.value }))} placeholder={tProblems('tagsPlaceholder')} className={inputCls} />
        <textarea value={keForm.root_cause} onChange={(e) => setKeForm((p) => ({ ...p, root_cause: e.target.value }))} placeholder={tProblems('rootCause')} className={`${textareaCls} md:col-span-2`} rows={2} />
        <textarea value={keForm.symptoms} onChange={(e) => setKeForm((p) => ({ ...p, symptoms: e.target.value }))} placeholder={tProblems('symptoms')} className={textareaCls} rows={2} />
        <textarea value={keForm.workaround} onChange={(e) => setKeForm((p) => ({ ...p, workaround: e.target.value }))} placeholder={tProblems('workaround')} className={textareaCls} rows={2} />
        <div className="flex items-center gap-2">
          <select value={keForm.severity} onChange={(e) => setKeForm((p) => ({ ...p, severity: e.target.value }))} className={selectCls}>
            {['low', 'medium', 'high', 'critical'].map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
          </select>
          <UserDateInput
            value={keForm.permanent_fix_eta}
            onChange={(value) => setKeForm((p) => ({ ...p, permanent_fix_eta: value }))}
            className={`${inputCls} pr-10`}
          />
        </div>
        <div className="space-y-2">
          {keForm.kb_article_id ? (
            <div className="flex items-center gap-2 text-sm">
              <span className="text-primary font-medium truncate">{keForm.kb_article_label}</span>
              <Button variant="ghost" size="sm" onClick={clearKbArticle} className="text-red-500 hover:text-red-700 shrink-0">{tActions('remove')}</Button>
            </div>
          ) : (
            <>
              <input
                value={kbSearch}
                onChange={(e) => setKbSearch(e.target.value)}
                placeholder={tProblems('searchKbArticlePlaceholder')}
                className={inputCls}
              />
              {kbResults.length > 0 && (
                <div className="space-y-1 max-h-32 overflow-y-auto border border-gray-200 rounded-lg bg-white">
                  {kbResults.map((a) => (
                    <button key={a.id} type="button" onClick={() => selectKbArticle(a)} className="w-full text-left px-2 py-1.5 hover:bg-gray-50">
                      <span className="text-xs text-gray-500 mr-2">{a.number}</span>
                      <span className="text-sm text-gray-900">{a.title}</span>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
        <div className="md:col-span-2 flex justify-end">
          <Button onClick={createKnownError} disabled={!keForm.title.trim() || !keForm.symptoms.trim() || !keForm.workaround.trim()}>{tProblems('addKnownError')}</Button>
        </div>
      </div>
      <div className="space-y-2">
        {knownErrors.map((ke) => (
          <div key={ke.id} className="p-2.5 rounded-lg bg-gray-50 space-y-2">
            <div className="flex items-center gap-3">
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-gray-900">{ke.title}</p>
                <p className="text-xs text-gray-500">{ke.severity || 'n/a'} · {ke.tags.join(', ') || tProblems('noTags')}</p>
                {ke.root_cause && <p className="text-xs text-gray-600 mt-1">{ke.root_cause}</p>}
                <p className="text-xs text-gray-600 mt-1">{ke.workaround}</p>
                {ke.kb_article_id ? (
                  <p className="text-xs text-primary mt-1">
                    {tProblems('linkedKbArticle')}:{' '}
                    <Link to={`/knowledge?articleId=${ke.kb_article_id}`} className="hover:underline">
                      {ke.kb_article_number || ke.kb_article_id} — {ke.kb_article_title || ''}
                    </Link>
                    <button
                      type="button"
                      onClick={() => unlinkKbArticle(ke)}
                      className="ml-2 text-red-500 hover:text-red-700"
                    >
                      {tProblems('unlinkKbArticle')}
                    </button>
                  </p>
                ) : (
                  <button
                    type="button"
                    onClick={() => setLinkingKeId(linkingKeId === ke.id ? null : ke.id)}
                    className="text-xs text-primary hover:text-primary/80 mt-1"
                  >
                    {tProblems('linkKbArticle')}
                  </button>
                )}
                {!ke.kb_article_id && (
                  <button
                    type="button"
                    onClick={() => createKbFromKnownError(ke)}
                    className="text-xs text-primary hover:text-primary/80 mt-1 ml-2"
                  >
                    {tProblems('createKnowledge')}
                  </button>
                )}
              </div>
              <button
                onClick={() => toggleKnownError(ke)}
                className={`text-xs px-2.5 py-1 rounded-full font-medium transition-colors ${ke.is_active ? 'bg-green-100 text-green-700 hover:bg-green-200' : 'bg-gray-100 text-gray-500 hover:bg-gray-200'}`}
              >
                {ke.is_active ? tStates('active') : tStates('inactive')}
              </button>
            </div>
            {linkingKeId === ke.id && !ke.kb_article_id && (
              <div className="space-y-1">
                <input
                  value={linkKbSearch}
                  onChange={(e) => setLinkKbSearch(e.target.value)}
                  placeholder={tProblems('searchKbArticlePlaceholder')}
                  className={inputCls}
                  autoFocus
                />
                {linkKbResults.length > 0 && (
                  <div className="space-y-1 max-h-32 overflow-y-auto border border-gray-200 rounded-lg bg-white">
                    {linkKbResults.map((a) => (
                      <button key={a.id} type="button" onClick={() => linkKbArticle(ke, a.id)} className="w-full text-left px-2 py-1.5 hover:bg-gray-50">
                        <span className="text-xs text-gray-500 mr-2">{a.number}</span>
                        <span className="text-sm text-gray-900">{a.title}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
        {knownErrors.length === 0 && <p className="text-sm text-gray-400 text-center py-4">{tProblems('noKnownErrors')}</p>}
      </div>
    </Card>
  );
}
