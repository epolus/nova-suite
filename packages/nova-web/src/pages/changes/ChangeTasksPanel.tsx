/* SPDX-License-Identifier: AGPL-3.0-only */
import { useState } from 'react';
import { Link } from 'react-router';
import { useTranslations } from 'use-intl';
import Card from '../../components/Card';
import Badge from '../../components/Badge';
import { Button } from '../../components/ui/button';
import type { AssignmentGroupItem, ChangeTask, ChangeTaskPhase } from '@/api/client';

const PHASES: ChangeTaskPhase[] = ['assessment', 'planning', 'implementation', 'review'];

export function ChangeTasksPanel({
  tasks,
  groups,
  readonly,
  onCreate,
  onUpdate,
}: {
  tasks: ChangeTask[];
  groups: AssignmentGroupItem[];
  readonly: boolean;
  onCreate: (data: { phase: ChangeTaskPhase; title: string; description: string; assignment_group_id: string }) => Promise<void>;
  onUpdate: (task: ChangeTask, data: Partial<ChangeTask>) => Promise<void>;
}) {
  const t = useTranslations('pages.changes');
  const tActions = useTranslations('common.actions');
  const [phase, setPhase] = useState<ChangeTaskPhase>('planning');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [groupId, setGroupId] = useState('');
  const [closeNotes, setCloseNotes] = useState<Record<string, string>>({});
  const inputCls = 'w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-ring focus:border-ring outline-hidden';

  return (
    <Card>
      <h3 className="font-semibold text-gray-900 mb-4">{t('changeTasks')}</h3>
      {!readonly && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-3 bg-gray-50 rounded-lg mb-4">
          <select value={phase} onChange={(e) => setPhase(e.target.value as ChangeTaskPhase)} className={`${inputCls} bg-white`}>
            {PHASES.map((item) => <option key={item} value={item}>{t(`taskPhases.${item}`)}</option>)}
          </select>
          <select value={groupId} onChange={(e) => setGroupId(e.target.value)} className={`${inputCls} bg-white`}>
            <option value="">{t('selectAssignmentGroup')}</option>
            {groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
          </select>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t('taskTitle')} className={inputCls} />
          <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder={t('taskDescription')} className={inputCls} />
          <div className="md:col-span-2 flex justify-end">
            <Button
              disabled={!title.trim()}
              onClick={() => {
                void onCreate({ phase, title: title.trim(), description, assignment_group_id: groupId }).then(() => {
                  setTitle('');
                  setDescription('');
                });
              }}
            >
              {t('addTask')}
            </Button>
          </div>
        </div>
      )}
      <div className="space-y-4">
        {PHASES.map((item) => {
          const phaseTasks = tasks.filter((task) => task.phase === item);
          if (phaseTasks.length === 0) return null;
          return (
            <div key={item}>
              <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-2">{t(`taskPhases.${item}`)}</h4>
              <div className="space-y-2">
                {phaseTasks.map((task) => {
                  const locked = readonly || task.status === 'closed' || task.status === 'cancelled' || task.status === 'pending';
                  return (
                    <div key={task.id} className="rounded-lg bg-gray-50 p-3 space-y-2">
                      <div className="flex items-start gap-3">
                        <div className="flex-1 min-w-0">
                          <p className="text-sm text-gray-900">
                            <Link to={`/change-tasks/${task.id}`} className="font-medium text-primary hover:text-primary/80">
                              {task.number}
                            </Link>
                            {' · '}{task.title}
                          </p>
                          {task.description && <p className="text-xs text-gray-500 mt-0.5">{task.description}</p>}
                          <p className="text-xs text-gray-500 mt-0.5">
                            {task.assignment_group_name || t('unassignedTask')}
                            {task.assigned_to_name ? ` · ${task.assigned_to_name}` : ''}
                          </p>
                        </div>
                        <Badge value={task.status} />
                      </div>
                      {!locked && (
                        <div className="flex flex-wrap items-center gap-2">
                          {task.status === 'open' && (
                            <Button size="sm" variant="outline" onClick={() => void onUpdate(task, { status: 'in_progress' })}>
                              {t('startTask')}
                            </Button>
                          )}
                          <input
                            value={closeNotes[task.id] ?? task.close_notes ?? ''}
                            onChange={(e) => setCloseNotes((prev) => ({ ...prev, [task.id]: e.target.value }))}
                            placeholder={t('closeNotes')}
                            className={`${inputCls} max-w-xs`}
                          />
                          <Button
                            size="sm"
                            disabled={!String(closeNotes[task.id] ?? task.close_notes ?? '').trim()}
                            onClick={() => void onUpdate(task, { status: 'closed', close_notes: closeNotes[task.id] ?? task.close_notes ?? '' })}
                          >
                            {t('closeTask')}
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => void onUpdate(task, { status: 'cancelled' })}>
                            {tActions('cancel')}
                          </Button>
                        </div>
                      )}
                      {task.status === 'pending' && <p className="text-xs text-gray-500">{t('taskPendingPhase')}</p>}
                      {task.close_notes && (task.status === 'closed' || task.status === 'cancelled') && (
                        <p className="text-xs text-gray-600">{task.close_notes}</p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
        {tasks.length === 0 && <p className="text-sm text-gray-400 text-center py-4">{t('noChangeTasks')}</p>}
      </div>
    </Card>
  );
}
