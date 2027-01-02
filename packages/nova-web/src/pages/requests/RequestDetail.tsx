/* SPDX-License-Identifier: AGPL-3.0-only */
import { useState, useEffect, useMemo } from 'react';
import { useParams, useLocation, Link } from 'react-router';
import { requests as requestsApi } from '../../api/client';
import type { ServiceRequest, RequestTask, FormField } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import PageHeader from '../../components/PageHeader';
import { RecordHeader } from '../../components/RecordHeader';
import Badge from '../../components/Badge';
import { Button } from '../../components/ui/button';
import Card from '../../components/Card';
import RelatedRecordsCard from '../../components/RelatedRecordsCard';
import Spinner from '../../components/Spinner';
import UnsavedChangesDialog from '../../components/ui/UnsavedChangesDialog';
import { useUnsavedChangesGuard } from '../../hooks/useUnsavedChangesGuard';
import { isFulfillerRole } from '../../utils/roles';
import { useFieldLabel } from '@/i18n/hooks';
import { useTranslations } from 'use-intl';
import { useLocaleContext } from '../../context/LocaleContext';
import { TaskCard } from './RequestTaskCard';
import { FormFieldValue } from './ResolvedRefs';
import { RequestDetailSidebar } from './RequestDetailSidebar';
import { RequestDetailsCard } from './RequestDetailsCard';
import EntityCustomFieldsCard from '../../components/EntityCustomFieldsCard';

export default function RequestDetail() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const { locale } = useLocaleContext();
  const location = useLocation();
  const tRequests = useTranslations('pages.requests');
  const tActions = useTranslations('common.actions');
  const tRecords = useTranslations('common.records');
  const fieldLabel = useFieldLabel();
  const [req, setReq] = useState<ServiceRequest | null>(null);
  const [tasks, setTasks] = useState<RequestTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [notes, setNotes] = useState('');
  const [taskNotes, setTaskNotes] = useState<Record<string, string>>({});
  const [prevId, setPrevId] = useState<string | null>(null);
  const [nextId, setNextId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState('');

  const isNotesDirty = useMemo(
    () => notes.trim().length > 0 || Object.values(taskNotes).some((value) => value.trim().length > 0),
    [notes, taskNotes],
  );

  const {
    dialogOpen: unsavedDialogOpen,
    guardNavigate,
    stayOnPage,
    leaveWithoutSaving,
  } = useUnsavedChangesGuard({
    isDirty: isNotesDirty,
  });

  const [prevFetchId, setPrevFetchId] = useState(id);
  if (id !== prevFetchId) {
    setPrevFetchId(id);
    setLoading(true);
    setLoadError('');
    setReq(null);
    setTasks([]);
  }

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    Promise.all([
      requestsApi.get(id),
      requestsApi.tasks(id).catch(() => ({ tasks: [] as RequestTask[] })),
    ])
      .then(([reqRes, tasksRes]) => {
        if (cancelled) return;
        setReq(reqRes);
        setTasks(tasksRes.tasks);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setReq(null);
        setTasks([]);
        setLoadError(err instanceof Error ? err.message : tRequests('loadFailed'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id, tRequests, locale]);

  useEffect(() => {
    if (!id) return;
    const listParams =
      (location.state as { listParams?: Record<string, string> } | null)?.listParams || {};
    requestsApi
      .nav(id, listParams)
      .then((nav) => {
        setPrevId(nav.prev_id);
        setNextId(nav.next_id);
      })
      .catch(() => {
        setPrevId(null);
        setNextId(null);
      });
  }, [id, location.state]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (e.key === 'ArrowLeft' && prevId) {
        guardNavigate(`/requests/${prevId}`, { state: location.state });
      } else if (e.key === 'ArrowRight' && nextId) {
        guardNavigate(`/requests/${nextId}`, { state: location.state });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [prevId, nextId, guardNavigate, location.state]);

  const handleApproval = async (action: 'approve' | 'reject') => {
    if (!id) return;
    setActionLoading(true);
    try {
      const updated = await requestsApi.approve(id, action, notes || undefined);
      setReq(updated);
      setNotes('');
    } catch (err) {
      console.error(err);
    } finally {
      setActionLoading(false);
    }
  };

  const handleTaskComplete = async (taskId: string, outcome: string, notes?: string) => {
    if (!id) return;
    setActionLoading(true);
    try {
      const updated = await requestsApi.completeTask(id, taskId, {
        outcome,
        notes: notes ?? (taskNotes[taskId] || undefined),
      });
      setTasks(tasks.map((t) => (t.id === updated.id ? updated : t)));
      setTaskNotes((prev) => ({ ...prev, [taskId]: '' }));
      // Refresh the request to get updated status
      const reqRes = await requestsApi.get(id);
      setReq(reqRes);
      // Reload tasks after a moment (workflow may have advanced to next group)
      setTimeout(async () => {
        const tasksRes = await requestsApi.tasks(id);
        setTasks(tasksRes.tasks);
      }, 1500);
    } catch (err) {
      console.error(err);
    } finally {
      setActionLoading(false);
    }
  };

  const handleAssign = async (taskId: string) => {
    if (!id) return;
    try {
      const updated = await requestsApi.assignTask(id, taskId);
      setTasks(tasks.map((t) => (t.id === updated.id ? updated : t)));
    } catch (err) {
      console.error(err);
    }
  };

  if (loading) return <Spinner />;
  if (!req) {
    return (
      <>
        <PageHeader title={tRequests('notFoundTitle')} description={tRequests('notFoundDescription')} />
        <Card>
          <p className="text-sm text-gray-700 mb-4">
            {loadError || tRequests('notFoundMessage')}
          </p>
          <Link to="/requests" className="text-primary text-sm font-medium hover:text-primary/80">
            &larr; {tRequests('backToMyRequests')}
          </Link>
        </Card>
      </>
    );
  }

  const hasTasks = tasks.length > 0;
  const canApprove =
    !hasTasks &&
    req.status === 'pending_approval' &&
    isFulfillerRole(user?.roles);

  // Group tasks by order
  const orderGroups = new Map<number, RequestTask[]>();
  for (const task of tasks) {
    const group = orderGroups.get(task.task_order) || [];
    group.push(task);
    orderGroups.set(task.task_order, group);
  }
  const sortedOrders = Array.from(orderGroups.keys()).sort((a, b) => a - b);

  // Compute overall progress
  const completedCount = tasks.filter((t) => t.status === 'completed').length;
  const totalActive = tasks.filter((t) => t.status !== 'skipped').length;

  return (
    <>
      <UnsavedChangesDialog
        open={unsavedDialogOpen}
        onStay={stayOnPage}
        onLeave={leaveWithoutSaving}
      />
      <RecordHeader
        onBack={() => guardNavigate(-1)}
        backLabel={tActions('back')}
        eyebrow={tRecords('request')}
        number={req.number}
        title={req.service_item_name || req.number}
        meta={
          <>
            <Badge value={req.status} />
            <Badge value={req.priority} />
            {req.requester_name ? <span>{req.requester_name}</span> : null}
          </>
        }
        icons={
          <>
            <Button type="button" size="icon" variant="outline" disabled={!prevId} title={tRequests('previousRequest')} aria-label={tRequests('previousRequest')} onClick={() => prevId && guardNavigate(`/requests/${prevId}`, { state: location.state })}>&#8592;</Button>
            <Button type="button" size="icon" variant="outline" disabled={!nextId} title={tRequests('nextRequest')} aria-label={tRequests('nextRequest')} onClick={() => nextId && guardNavigate(`/requests/${nextId}`, { state: location.state })}>&#8594;</Button>
          </>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Main details */}
        <div className="lg:col-span-2 space-y-6">
          <RequestDetailsCard req={req} />

          {id && (
            <EntityCustomFieldsCard
              entityType="request"
              entityId={id}
              section="details"
              canEdit={Boolean(user && (isFulfillerRole(user.roles) || user.id === req.requester_id || user.id === req.requested_for))}
            />
          )}

          {id && <RelatedRecordsCard entityType="request" entityId={id} />}

          {/* Form data */}
          {req.form_data && Object.keys(req.form_data).length > 0 && (
          <Card>
            <h3 className="font-semibold text-gray-900 mb-4">{tRequests('submittedData')}</h3>
            <dl className="space-y-3 text-sm">
              {Object.entries(req.form_data).map(([key, value]) => {
                const fieldDef = req.form_schema?.fields?.find((f: FormField) => f.name === key);
                const label = fieldDef?.label || key.replace(/_/g, ' ');
                return (
                  <div key={key}>
                    <dt className="text-gray-500 capitalize">{label}</dt>
                    <dd className="font-medium text-gray-900 mt-0.5">
                      <FormFieldValue type={fieldDef?.type} value={value} optionLabels={fieldDef?.option_labels} />
                    </dd>
                  </div>
                );
              })}
            </dl>
          </Card>
          )}

          {req.delivery_info && (req.delivery_info.location || req.delivery_info.date_needed || req.delivery_info.instructions) && (
            <Card>
              <h3 className="font-semibold text-gray-900 mb-4">{tRequests('deliveryInformation')}</h3>
              <dl className="space-y-3 text-sm">
                {req.delivery_info.location && (
                  <div>
                    <dt className="text-gray-500">{fieldLabel('location')}</dt>
                    <dd className="font-medium text-gray-900 mt-0.5">{req.delivery_info.location}</dd>
                  </div>
                )}
                {req.delivery_info.date_needed && (
                  <div>
                    <dt className="text-gray-500">{tRequests('dateNeeded')}</dt>
                    <dd className="font-medium text-gray-900 mt-0.5">{req.delivery_info.date_needed}</dd>
                  </div>
                )}
                {req.delivery_info.instructions && (
                  <div>
                    <dt className="text-gray-500">{tRequests('specialInstructions')}</dt>
                    <dd className="font-medium text-gray-900 mt-0.5">{req.delivery_info.instructions}</dd>
                  </div>
                )}
              </dl>
            </Card>
          )}

          {req.notes && (
            <Card>
              <h3 className="font-semibold text-gray-900 mb-2">{fieldLabel('notes')}</h3>
              <p className="text-sm text-gray-700 whitespace-pre-wrap">{req.notes}</p>
            </Card>
          )}

          {/* Workflow Tasks */}
          {hasTasks && (
            <Card>
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-semibold text-gray-900">{tRequests('fulfillmentTasks')}</h3>
                <span className="text-xs text-gray-500">{tRequests('completedCount', { completed: completedCount, total: totalActive })}</span>
              </div>

              {/* Progress bar */}
              <div className="w-full h-2 bg-gray-100 rounded-full mb-6 overflow-hidden">
                <div
                  className="h-full bg-primary rounded-full transition-all duration-500"
                  style={{ width: `${totalActive > 0 ? (completedCount / totalActive) * 100 : 0}%` }}
                />
              </div>

              {/* Task groups */}
              <div className="space-y-4">
                {sortedOrders.map((order) => {
                  const group = orderGroups.get(order)!;
                  const isParallel = group.length > 1;
                  const groupDone = group.every((t) => ['completed', 'skipped', 'rejected'].includes(t.status));

                  return (
                    <div key={order} className={`rounded-xl border overflow-hidden ${groupDone ? 'border-green-200' : 'border-gray-200'}`}>
                      <div className={`px-4 py-2 flex items-center gap-2 ${groupDone ? 'bg-green-50' : 'bg-gray-50'} border-b border-gray-200`}>
                        <span className={`w-6 h-6 rounded-full text-xs font-bold flex items-center justify-center ${
                          groupDone ? 'bg-green-600 text-white' : 'bg-primary text-primary-foreground'
                        }`}>{order}</span>
                        <span className="text-xs font-medium text-gray-500">
                          {tRequests('step', { order })}{isParallel ? ` ${tRequests('parallelTasks', { count: group.length })}` : ''}
                        </span>
                      </div>
                      <div className={isParallel ? 'grid grid-cols-1 md:grid-cols-2 divide-x divide-gray-100' : ''}>
                        {group.map((task) => (
                          <TaskCard
                            key={task.id}
                            task={task}
                            requestId={id!}
                            currentUserId={user?.id}
                            approvalSubjectId={req.requested_for ?? req.requester_id}
                            actionLoading={actionLoading}
                            taskNote={taskNotes[task.id] || ''}
                            onNoteChange={(val) => setTaskNotes((prev) => ({ ...prev, [task.id]: val }))}
                            onComplete={handleTaskComplete}
                            onAssign={handleAssign}
                          />
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>
          )}
        </div>

        {/* Sidebar */}
        <RequestDetailSidebar
          req={req}
          tasks={tasks}
          canApprove={canApprove}
          notes={notes}
          onNotesChange={setNotes}
          actionLoading={actionLoading}
          onApproval={handleApproval}
        />
      </div>
    </>
  );
}
