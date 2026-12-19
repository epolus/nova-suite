/* SPDX-License-Identifier: AGPL-3.0-only */
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { incidents as incidentsApi, type Incident } from '@/api/client';
import Card from '@/components/Card';
import { Button } from '@/components/ui/button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { useTranslations } from 'use-intl';

export function IncidentCollaborationCard({
  incident,
  readonly,
  linkedProblemIds = [],
}: {
  incident: Incident;
  readonly: boolean;
  linkedProblemIds?: string[];
}) {
  const t = useTranslations('pages.incidents');
  const tActions = useTranslations('common.actions');
  const navigate = useNavigate();
  const [watchers, setWatchers] = useState<Array<{ user_id: string; display_name: string; list_type: string }>>([]);
  const [tasks, setTasks] = useState<Array<{ id: string; number: string; title: string; status: string }>>([]);
  const [children, setChildren] = useState<Incident[]>([]);
  const [sameCaller, setSameCaller] = useState<Incident[]>([]);
  const [emails, setEmails] = useState<Array<{ id: string; subject?: string; from_address?: string }>>([]);
  const [users, setUsers] = useState<Array<{ id: string; display_name: string }>>([]);
  const [taskTitle, setTaskTitle] = useState('');
  const [watcherId, setWatcherId] = useState('');
  const [listType, setListType] = useState<'watch' | 'work_notes'>('watch');
  const [restricted, setRestricted] = useState(Boolean(incident.restricted));
  const [copyMode, setCopyMode] = useState<'copy' | 'child' | null>(null);
  const [copying, setCopying] = useState(false);

  const reload = useCallback(() => {
    incidentsApi.watchers(incident.id).then((r) => setWatchers(r.watchers)).catch(() => {});
    incidentsApi.tasks(incident.id).then((r) => setTasks(r.tasks)).catch(() => {});
    incidentsApi.children(incident.id).then((r) => setChildren(r.incidents)).catch(() => {});
    incidentsApi.sameCaller(incident.id).then((r) => setSameCaller(r.incidents)).catch(() => {});
    incidentsApi.emails(incident.id).then((r) => setEmails(r.emails as Array<{ id: string; subject?: string; from_address?: string }>)).catch(() => {});
  }, [incident.id]);

  useEffect(() => { reload(); }, [reload]);
  useEffect(() => {
    if (readonly) return;
    incidentsApi.callers().then((r) => setUsers(r.users.map((u) => ({ id: u.id, display_name: u.display_name })))).catch(() => {});
  }, [readonly]);

  return (
    <div className="space-y-4">
      <Card>
        <h3 className="font-semibold mb-2">{t('collaboration')}</h3>
        <p className="text-sm text-muted-foreground mb-3">
          {t('openedVia')}: {incident.opened_via || '—'} · {t('company')}: {incident.company_name || '—'}
          {incident.parent_incident_number ? ` · ${t('parentIncident')}: ${incident.parent_incident_number}` : ''}
          {incident.restricted ? ` · ${t('restricted')}` : ''}
          {incident.reopen_count ? ` · ${t('reopenCount')}: ${incident.reopen_count}` : ''}
          {incident.duplicate_of_number ? ` · ${t('duplicateOf')}: ${incident.duplicate_of_number}` : ''}
        </p>
        {!readonly && (
          <div className="flex flex-wrap gap-2 mb-3">
            <Button size="sm" variant="outline" onClick={() => setCopyMode('copy')}>{t('copyIncident')}</Button>
            <Button size="sm" variant="outline" onClick={() => setCopyMode('child')}>{t('createChild')}</Button>
            <Button size="sm" variant="outline" onClick={() => incidentsApi.createProblem(incident.id).then((row) => navigate(`/problems/${row.id}`))}>{t('createProblem')}</Button>
            <Button size="sm" variant="outline" onClick={() => incidentsApi.createChange(incident.id).then((row) => navigate(`/changes/${row.id}`))}>{t('createChange')}</Button>
            {(incident.status === 'resolved' || incident.status === 'closed') && (
              <Button size="sm" variant="outline" onClick={() => incidentsApi.createKnowledge(incident.id).then(() => reload())}>{t('createKnowledge')}</Button>
            )}
            {linkedProblemIds[0] ? (
              <Button size="sm" variant="outline" onClick={() => incidentsApi.communicateProblem(incident.id, linkedProblemIds[0]!)}>{t('communicateProblem')}</Button>
            ) : null}
          </div>
        )}
        {!readonly && (
          <div className="flex flex-wrap items-center gap-3 mb-3 text-sm">
            <label className="inline-flex items-center gap-2">
              <input type="checkbox" checked={restricted} onChange={(e) => {
                const next = e.target.checked;
                setRestricted(next);
                void incidentsApi.update(incident.id, { restricted: next });
              }} />
              {t('restricted')}
            </label>
          </div>
        )}
        <div className="grid gap-4 md:grid-cols-2 text-sm">
          <div>
            <h4 className="font-medium mb-1">{t('watchList')}</h4>
            {watchers.length === 0 ? <p className="text-muted-foreground">{t('noneLinked')}</p> : watchers.map((w) => (
              <p key={`${w.user_id}-${w.list_type}`} className="flex items-center gap-2">
                <span>{w.display_name} ({w.list_type})</span>
                {!readonly && (
                  <button
                    type="button"
                    className="text-primary"
                    onClick={() => incidentsApi.removeWatcher(incident.id, w.user_id, w.list_type === 'work_notes' ? 'work_notes' : 'watch').then(reload)}
                  >
                    {tActions('remove')}
                  </button>
                )}
              </p>
            ))}
            {!readonly && (
              <div className="flex gap-2 mt-2">
                <select className="border rounded px-2 py-1 flex-1" value={watcherId} onChange={(e) => setWatcherId(e.target.value)}>
                  <option value="">{t('selectUser')}</option>
                  {users.map((u) => <option key={u.id} value={u.id}>{u.display_name}</option>)}
                </select>
                <select className="border rounded px-2 py-1" value={listType} onChange={(e) => setListType(e.target.value as 'watch' | 'work_notes')}>
                  <option value="watch">{t('watchList')}</option>
                  <option value="work_notes">{t('workNotesList')}</option>
                </select>
                <Button size="sm" onClick={() => watcherId && incidentsApi.addWatcher(incident.id, watcherId, listType).then(() => { setWatcherId(''); reload(); })}>{t('addWatcher')}</Button>
              </div>
            )}
          </div>
          <div>
            <h4 className="font-medium mb-1">{t('incidentTasks')}</h4>
            {tasks.map((task) => (
              <p key={task.id}>
                {task.number} {task.title} · {task.status}
                {!readonly && task.status !== 'completed' && (
                  <button className="ml-2 text-primary" onClick={() => incidentsApi.updateTask(incident.id, task.id, { status: 'completed' }).then(reload)}>{t('completeTask')}</button>
                )}
              </p>
            ))}
            {!readonly && (
              <form className="flex gap-2 mt-2" onSubmit={(e) => {
                e.preventDefault();
                if (!taskTitle.trim()) return;
                incidentsApi.createTask(incident.id, { title: taskTitle.trim() }).then(() => { setTaskTitle(''); reload(); });
              }}>
                <input className="flex-1 border rounded px-2 py-1" value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} placeholder={t('taskTitle')} />
                <Button size="sm" type="submit">{t('addTask')}</Button>
              </form>
            )}
          </div>
          <div>
            <h4 className="font-medium mb-1">{t('childIncidents')}</h4>
            {children.map((row) => (
              <button key={row.id} className="block text-primary" onClick={() => navigate(`/incidents/${row.id}`)}>{row.number} {row.title}</button>
            ))}
          </div>
          <div>
            <h4 className="font-medium mb-1">{t('sameCaller')}</h4>
            {sameCaller.map((row) => (
              <button key={row.id} className="block text-primary" onClick={() => navigate(`/incidents/${row.id}`)}>{row.number} {row.title}</button>
            ))}
          </div>
        </div>
      </Card>
      <Card>
        <h3 className="font-semibold mb-2">{t('emails')}</h3>
        {emails.length === 0 ? <p className="text-sm text-muted-foreground">{t('noneLinked')}</p> : emails.map((email) => (
          <p key={email.id} className="text-sm">{email.subject || email.from_address || email.id}</p>
        ))}
      </Card>
      <ConfirmDialog
        open={copyMode !== null}
        title={copyMode === 'child' ? t('createChild') : t('copyIncident')}
        message={copyMode === 'child' ? t('createChildConfirm', { number: incident.number }) : t('copyIncidentConfirm', { number: incident.number })}
        confirmLabel={copyMode === 'child' ? t('createChild') : t('copyIncident')}
        loading={copying}
        onCancel={() => { if (!copying) setCopyMode(null); }}
        onConfirm={() => {
          if (!copyMode || copying) return;
          setCopying(true);
          incidentsApi.copy(incident.id, copyMode === 'child')
            .then((row) => navigate(`/incidents/${row.id}`))
            .finally(() => {
              setCopying(false);
              setCopyMode(null);
            });
        }}
      />
    </div>
  );
}
