/* SPDX-License-Identifier: AGPL-3.0-only */
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useTranslations } from 'use-intl';
import { changes } from '@/api/client';
import type { ChangeTaskListItem } from '@/api/client';
import { useAuth } from '@/context/AuthContext';
import PageHeader from '@/components/PageHeader';
import Card from '@/components/Card';
import Badge from '@/components/Badge';
import Spinner from '@/components/Spinner';
import { Button } from '@/components/ui/button';
import { formatDateTime } from '@/utils/dateTime';

export default function ChangeTaskDetailPage() {
  const { taskId = '' } = useParams();
  const { user } = useAuth();
  const t = useTranslations('pages.changeTasks');
  const tChanges = useTranslations('pages.changes');
  const tActions = useTranslations('common.actions');
  const tFields = useTranslations('common.fields');
  const tTable = useTranslations('common.table');
  const [task, setTask] = useState<ChangeTaskListItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [error, setError] = useState('');
  const [closeNotes, setCloseNotes] = useState('');

  const [prevTaskId, setPrevTaskId] = useState(taskId);
  if (taskId !== prevTaskId) {
    setPrevTaskId(taskId);
    setLoading(true);
    setError('');
    setTask(null);
    setCloseNotes('');
  }

  useEffect(() => {
    if (!taskId) return;
    let cancelled = false;
    changes.task(taskId)
      .then((res) => {
        if (cancelled) return;
        setTask(res);
        setCloseNotes(res.close_notes || '');
        setLoading(false);
      })
      .catch((err: Error) => {
        if (cancelled) return;
        setError(err.message || t('loadFailed'));
        setLoading(false);
      });
    return () => { cancelled = true; };
  }, [taskId, t]);

  const refresh = async () => {
    if (!taskId) return;
    const res = await changes.task(taskId);
    setTask(res);
    setCloseNotes(res.close_notes || '');
  };

  const updateTask = async (patch: Partial<ChangeTaskListItem>) => {
    if (!task) return;
    setActionLoading(true);
    setError('');
    try {
      await changes.updateTask(task.change_id, task.id, patch);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : tChanges('taskSaveFailed'));
    } finally {
      setActionLoading(false);
    }
  };

  if (loading) return <Spinner />;
  if (!task) {
    return (
      <>
        <PageHeader title={t('detailTitle')} description={t('detailDescription')} />
        <Card>
          <p className="text-sm text-red-600">{error || t('taskNotFound')}</p>
          <Link to="/change-tasks" className="mt-3 inline-block text-sm font-medium text-primary hover:text-primary/80">
            {t('backToChangeTasks')}
          </Link>
        </Card>
      </>
    );
  }

  const changeClosed = task.change_status === 'closed' || task.change_status === 'cancelled';
  const workable = !changeClosed && (task.status === 'open' || task.status === 'in_progress');

  return (
    <>
      <PageHeader
        title={task.title}
        description={t('taskNumber', { number: task.number })}
        action={
          <div className="flex items-center gap-2">
            <Link
              to="/change-tasks"
              className="px-3 py-2 border border-gray-200 rounded-lg text-sm font-medium text-gray-600 hover:bg-gray-50"
            >
              {t('backToChangeTasks')}
            </Link>
            <Link
              to={`/changes/${task.change_id}`}
              className="px-3 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:bg-primary/90"
            >
              {t('openChange')}
            </Link>
          </div>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-2">
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge value={task.status} />
              <span className="text-sm text-gray-600">{tChanges(`taskPhases.${task.phase}`)}</span>
              <span className="text-xs text-gray-400">#{task.number}</span>
            </div>

            <div className="rounded-lg border border-gray-100 bg-gray-50 px-4 py-3">
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">{t('changeContext')}</p>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <Link to={`/changes/${task.change_id}`} className="font-semibold text-primary hover:text-primary/80">
                  {task.change_number}
                </Link>
                <span className="text-gray-400">•</span>
                <span className="text-gray-700">{task.change_title}</span>
              </div>
              <p className="text-xs text-gray-500 mt-1">
                {tChanges(`stages.${task.change_stage}`)}
              </p>
            </div>

            <div>
              <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">{tFields('description')}</h3>
              <p className="text-sm text-gray-800 whitespace-pre-wrap">{task.description || tTable('emDash')}</p>
            </div>

            {task.status === 'pending' && (
              <p className="text-sm text-gray-500">{tChanges('taskPendingPhase')}</p>
            )}

            {(task.status === 'closed' || task.status === 'cancelled') && (
              <div>
                <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">{tChanges('closeNotes')}</h3>
                <p className="text-sm text-gray-700 whitespace-pre-wrap">{task.close_notes || tTable('emDash')}</p>
              </div>
            )}

            {workable && (
              <div className="pt-2 border-t border-gray-100 space-y-3">
                <div className="flex flex-wrap gap-2">
                  {!task.assigned_to && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={actionLoading || !user?.id}
                      onClick={() => void updateTask({ assigned_to: user?.id || null })}
                    >
                      {t('assignToMe')}
                    </Button>
                  )}
                  {task.status === 'open' && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={actionLoading}
                      onClick={() => void updateTask({ status: 'in_progress' })}
                    >
                      {tChanges('startTask')}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={actionLoading}
                    onClick={() => void updateTask({ status: 'cancelled' })}
                  >
                    {tActions('cancel')}
                  </Button>
                </div>
                <div>
                  <label htmlFor="change-task-close-notes" className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">
                    {tChanges('closeNotes')}
                  </label>
                  <textarea
                    id="change-task-close-notes"
                    value={closeNotes}
                    onChange={(e) => setCloseNotes(e.target.value)}
                    rows={3}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-ring focus:border-ring outline-hidden"
                  />
                </div>
                <Button
                  disabled={actionLoading || !closeNotes.trim()}
                  onClick={() => void updateTask({ status: 'closed', close_notes: closeNotes.trim() })}
                >
                  {tChanges('closeTask')}
                </Button>
              </div>
            )}

            {error && <p className="text-sm text-red-600">{error}</p>}
          </div>
        </Card>

        <Card>
          <h3 className="text-sm font-semibold text-gray-900 mb-3">{t('taskDetails')}</h3>
          <div className="space-y-3 text-sm">
            <div>
              <span className="text-gray-500">{t('columns.change')}</span>
              <div className="font-medium">
                <Link to={`/changes/${task.change_id}`} className="text-primary hover:text-primary/80">
                  {task.change_number}
                </Link>
              </div>
            </div>
            <div>
              <span className="text-gray-500">{t('changeStatus')}</span>
              <div className="mt-0.5"><Badge value={task.change_status} /></div>
            </div>
            <div>
              <span className="text-gray-500">{t('columns.phase')}</span>
              <div className="font-medium">{tChanges(`taskPhases.${task.phase}`)}</div>
            </div>
            <div>
              <span className="text-gray-500">{tFields('assignmentGroup')}</span>
              <div className="font-medium">{task.assignment_group_name || tTable('emDash')}</div>
            </div>
            <div>
              <span className="text-gray-500">{tFields('assignedTo')}</span>
              <div className="font-medium">{task.assigned_to_name || t('unassigned')}</div>
            </div>
            <div>
              <span className="text-gray-500">{tFields('created')}</span>
              <div className="font-medium">{formatDateTime(task.created_at)}</div>
            </div>
            <div>
              <span className="text-gray-500">{tFields('updated')}</span>
              <div className="font-medium">{formatDateTime(task.updated_at)}</div>
            </div>
            <div>
              <span className="text-gray-500">{t('completed')}</span>
              <div className="font-medium">{task.completed_at ? formatDateTime(task.completed_at) : tTable('emDash')}</div>
            </div>
          </div>
        </Card>
      </div>
    </>
  );
}
