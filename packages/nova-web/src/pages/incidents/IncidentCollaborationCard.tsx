/* SPDX-License-Identifier: AGPL-3.0-only */
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { incidents as incidentsApi, knowledge as knowledgeApi, type Incident, type KnowledgeIncidentResolution, type UserListItem } from '@/api/client';
import { Link } from 'react-router';
import Card from '@/components/Card';
import { SearchableDropdown } from '@/components/SearchableDropdown';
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
  const [children, setChildren] = useState<Incident[]>([]);
  const [sameCaller, setSameCaller] = useState<Incident[]>([]);
  const [emails, setEmails] = useState<Array<{ id: string; subject?: string; from_address?: string }>>([]);
  const [users, setUsers] = useState<UserListItem[]>([]);
  const [watcherId, setWatcherId] = useState('');
  const [listType, setListType] = useState<'watch' | 'work_notes'>('watch');
  const [restricted, setRestricted] = useState(Boolean(incident.restricted));
  const [resolutions, setResolutions] = useState<KnowledgeIncidentResolution[]>([]);
  const [copyMode, setCopyMode] = useState<'copy' | 'child' | null>(null);
  const [copying, setCopying] = useState(false);

  const reload = useCallback(() => {
    knowledgeApi.incidentResolutions(incident.id).then((res) => setResolutions(res.resolutions)).catch(() => setResolutions([]));
    incidentsApi.watchers(incident.id).then((r) => setWatchers(r.watchers)).catch(() => {});
    incidentsApi.children(incident.id).then((r) => setChildren(r.incidents)).catch(() => {});
    incidentsApi.sameCaller(incident.id).then((r) => setSameCaller(r.incidents)).catch(() => {});
    incidentsApi.emails(incident.id).then((r) => setEmails(r.emails as Array<{ id: string; subject?: string; from_address?: string }>)).catch(() => {});
  }, [incident.id]);

  useEffect(() => { reload(); }, [reload]);
  useEffect(() => {
    if (readonly) return;
    incidentsApi.callers().then((r) => setUsers(r.users)).catch(() => {});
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
              <>
                <Button size="sm" variant="outline" onClick={() => incidentsApi.createKnowledge(incident.id).then((created) => navigate(`/knowledge?articleId=${created.id}`))}>{t('createKnowledge')}</Button>
                <Button size="sm" variant="outline" onClick={() => knowledgeApi.createGap({ title: incident.title, description: incident.description || undefined, source: 'incident', incident_id: incident.id })}>{t('noArticleHelped')}</Button>
              </>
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
              <div className="flex flex-wrap items-center gap-2 mt-2">
                <SearchableDropdown<UserListItem>
                  className="min-w-48 flex-1"
                  ariaLabel={t('searchUser')}
                  items={users}
                  selectedId={watcherId}
                  onSelect={setWatcherId}
                  onClear={() => setWatcherId('')}
                  getItemId={(u) => u.id}
                  getDisplayText={(u) => u.display_name}
                  filterFn={(u, q) => {
                    const s = q.toLowerCase();
                    return u.display_name.toLowerCase().includes(s) || u.email.toLowerCase().includes(s);
                  }}
                  placeholder={t('searchUser')}
                  renderItem={(u) => (
                    <>
                      <span className="font-medium">{u.display_name}</span>
                      {u.vip && (
                        <span className="ml-2 inline-flex items-center px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-semibold uppercase">{t('vip')}</span>
                      )}
                      <span className="text-gray-400 ml-2">{u.email}</span>
                    </>
                  )}
                />
                <select className="border rounded px-2 py-1" value={listType} onChange={(e) => setListType(e.target.value as 'watch' | 'work_notes')}>
                  <option value="watch">{t('watchList')}</option>
                  <option value="work_notes">{t('workNotesList')}</option>
                </select>
                <Button size="sm" onClick={() => watcherId && incidentsApi.addWatcher(incident.id, watcherId, listType).then(() => { setWatcherId(''); reload(); })}>{t('addWatcher')}</Button>
              </div>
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
      {(incident.knowledge_article_id || resolutions.length > 0) && (
        <div className="mt-3 text-sm">
          <h4 className="font-medium mb-1">{t('linkedKnowledge')}</h4>
          {incident.knowledge_article_id && (
            <Link className="text-primary" to={`/knowledge?articleId=${incident.knowledge_article_id}`}>{t('createdKnowledge')}</Link>
          )}
          {resolutions.map((row) => (
            <p key={row.kb_id}>
              <Link className="text-primary" to={`/knowledge?articleId=${row.kb_id}`}>{row.kb_number} — {row.kb_title}</Link>
            </p>
          ))}
        </div>
      )}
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
