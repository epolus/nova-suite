/* SPDX-License-Identifier: AGPL-3.0-only */
import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'use-intl';
import { changes } from '../../api/client';
import type { AssignmentGroupItem, CabMeeting, ChangeBlackout, ChangeRiskQuestion, ChangeTaskPhase, ChangeType, StandardChangeTaskTemplate, StandardChangeTemplate } from '../../api/client';
import PageHeader from '../../components/PageHeader';
import Card from '../../components/Card';
import UserDateTimeInput from '../../components/UserDateTimeInput';
import { formatDateTime } from '../../utils/dateTime';

export default function ChangeAdminPage() {
  const tPage = useTranslations('pages.admin.changeAdmin');
  const [types, setTypes] = useState<ChangeType[]>([]);
  const [templates, setTemplates] = useState<StandardChangeTemplate[]>([]);
  const [groups, setGroups] = useState<AssignmentGroupItem[]>([]);
  const [meetings, setMeetings] = useState<CabMeeting[]>([]);
  const [blackouts, setBlackouts] = useState<ChangeBlackout[]>([]);
  const [riskQuestions, setRiskQuestions] = useState<ChangeRiskQuestion[]>([]);
  const [loadError, setLoadError] = useState('');
  const [newType, setNewType] = useState({ name: 'normal', description: '', requires_cab_approval: true, requires_manager_approval: true, auto_approve: false });
  const [newTemplate, setNewTemplate] = useState({ change_type_id: '', name: '', category: '', implementation_plan_template: '', backout_plan_template: '', test_plan_template: '' });
  const [newMeeting, setNewMeeting] = useState({ title: '', scheduled_at: '' });
  const [newBlackout, setNewBlackout] = useState({ name: '', start_date: '', end_date: '', reason: '' });
  const [newQuestion, setNewQuestion] = useState({ prompt: '', weight: '1', sort_order: '0' });
  const [editingTemplateId, setEditingTemplateId] = useState<string | null>(null);
  const [editTemplate, setEditTemplate] = useState({ name: '', category: '', implementation_plan_template: '', backout_plan_template: '', test_plan_template: '', pre_assessed_risk: 'low' as StandardChangeTemplate['pre_assessed_risk'] });
  const [newTask, setNewTask] = useState({ phase: 'planning' as ChangeTaskPhase, title: '', description: '', assignment_group_id: '' });

  const load = useCallback(() => {
    Promise.all([
      changes.types(),
      changes.standardTemplates(),
      changes.cabMeetings(),
      changes.blackouts(),
      changes.riskQuestions(true),
      changes.assignmentGroups(),
    ])
      .then(([typesRes, s, m, b, q, g]) => {
        setLoadError('');
        setTypes(typesRes.change_types);
        setTemplates(s.templates);
        setMeetings(m.meetings);
        setBlackouts(b.blackouts);
        setRiskQuestions(q.questions);
        setGroups(g.assignment_groups);
        setNewTemplate((p) => ({ ...p, change_type_id: p.change_type_id || typesRes.change_types[0]?.id || '' }));
      })
      .catch((err: unknown) => {
        setLoadError(err instanceof Error ? err.message : tPage('loadFailed'));
      });
  }, [tPage]);

  useEffect(() => {
    load();
  }, [load]);

  const moveTemplateTask = async (
    templateId: string,
    phaseTasks: StandardChangeTaskTemplate[],
    index: number,
    direction: -1 | 1,
  ) => {
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= phaseTasks.length) return;
    const ordered = phaseTasks.slice();
    const moved = ordered[index];
    if (!moved) return;
    ordered.splice(index, 1);
    ordered.splice(nextIndex, 0, moved);
    await Promise.all(ordered.map((task, sortOrder) => (
      task.sort_order === sortOrder
        ? Promise.resolve()
        : changes.updateTemplateTask(templateId, task.id, { sort_order: sortOrder })
    )));
    load();
  };

  return (
    <>
      <PageHeader title={tPage('title')} description={tPage('description')} />
      {loadError && (
        <Card className="mb-4 border-red-200 bg-red-50">
          <p className="text-sm text-red-700">{loadError}</p>
        </Card>
      )}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <Card>
          <h3 className="text-sm font-semibold text-gray-900 mb-3">{tPage('changeTypes')}</h3>
          <div className="space-y-2 mb-4">
            {types.map((typeItem) => (
              <div key={typeItem.id} className="p-2 border rounded-lg">
                <p className="text-sm font-medium">{typeItem.name}</p>
                <p className="text-xs text-gray-500">{typeItem.description || tPage('noDescription')}</p>
                <label className="text-xs flex items-center gap-2 mt-1">
                  <input type="checkbox" checked={typeItem.is_active} onChange={(e) => changes.updateType(typeItem.id, { is_active: e.target.checked }).then(load)} />
                  {tPage('active')}
                </label>
              </div>
            ))}
          </div>
          <div className="space-y-2">
            <input value={newType.name} onChange={(e) => setNewType((p) => ({ ...p, name: e.target.value }))} className="w-full px-3 py-2 border rounded-lg text-sm" placeholder={tPage('typeNamePlaceholder')} />
            <input value={newType.description} onChange={(e) => setNewType((p) => ({ ...p, description: e.target.value }))} className="w-full px-3 py-2 border rounded-lg text-sm" placeholder={tPage('descriptionPlaceholder')} />
            <div className="flex items-center gap-3 text-xs">
              <label className="flex items-center gap-1"><input type="checkbox" checked={newType.requires_cab_approval} onChange={(e) => setNewType((p) => ({ ...p, requires_cab_approval: e.target.checked }))} /> {tPage('cab')}</label>
              <label className="flex items-center gap-1"><input type="checkbox" checked={newType.requires_manager_approval} onChange={(e) => setNewType((p) => ({ ...p, requires_manager_approval: e.target.checked }))} /> {tPage('manager')}</label>
              <label className="flex items-center gap-1"><input type="checkbox" checked={newType.auto_approve} onChange={(e) => setNewType((p) => ({ ...p, auto_approve: e.target.checked }))} /> {tPage('autoApprove')}</label>
            </div>
            <button onClick={() => changes.createType(newType).then(() => { setNewType({ name: 'normal', description: '', requires_cab_approval: true, requires_manager_approval: true, auto_approve: false }); load(); })} className="px-3 py-2 bg-primary text-primary-foreground rounded-lg text-sm">{tPage('addType')}</button>
          </div>
        </Card>

        <Card>
          <h3 className="text-sm font-semibold text-gray-900 mb-3">{tPage('standardTemplates')}</h3>
          <div className="space-y-2 mb-4 max-h-[36rem] overflow-y-auto">
            {templates.map((t) => (
              <div key={t.id} className="p-2 border rounded-lg">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium">{t.name}</p>
                    <p className="text-xs text-gray-500">{t.change_type_name} • {t.category || tPage('uncategorized')}</p>
                    <p className="text-xs text-gray-500">
                      {t.success_rate == null
                        ? tPage('noClosedOutcomes')
                        : tPage('successRate', { rate: Number(t.success_rate).toFixed(2), count: Number(t.usage_count) })}
                    </p>
                    <p className="text-xs text-gray-500">{tPage('taskTemplateCount', { count: t.task_templates?.length || 0 })}</p>
                  </div>
                  <button
                    type="button"
                    className="text-xs text-primary"
                    onClick={() => {
                      setEditingTemplateId(t.id);
                      setEditTemplate({
                        name: t.name,
                        category: t.category || '',
                        implementation_plan_template: t.implementation_plan_template || '',
                        backout_plan_template: t.backout_plan_template || '',
                        test_plan_template: t.test_plan_template || '',
                        pre_assessed_risk: t.pre_assessed_risk,
                      });
                    }}
                  >
                    {tPage('editTemplate')}
                  </button>
                </div>
                {editingTemplateId === t.id && (
                  <div className="mt-3 space-y-2 border-t pt-3">
                    <input value={editTemplate.name} onChange={(e) => setEditTemplate((p) => ({ ...p, name: e.target.value }))} className="w-full px-3 py-2 border rounded-lg text-sm" />
                    <input value={editTemplate.category} onChange={(e) => setEditTemplate((p) => ({ ...p, category: e.target.value }))} className="w-full px-3 py-2 border rounded-lg text-sm" placeholder={tPage('categoryPlaceholder')} />
                    <textarea value={editTemplate.implementation_plan_template} onChange={(e) => setEditTemplate((p) => ({ ...p, implementation_plan_template: e.target.value }))} className="w-full px-3 py-2 border rounded-lg text-sm" rows={2} placeholder={tPage('implementationTemplate')} />
                    <textarea value={editTemplate.backout_plan_template} onChange={(e) => setEditTemplate((p) => ({ ...p, backout_plan_template: e.target.value }))} className="w-full px-3 py-2 border rounded-lg text-sm" rows={2} placeholder={tPage('backoutTemplate')} />
                    <textarea value={editTemplate.test_plan_template} onChange={(e) => setEditTemplate((p) => ({ ...p, test_plan_template: e.target.value }))} className="w-full px-3 py-2 border rounded-lg text-sm" rows={2} placeholder={tPage('testPlanTemplate')} />
                    <select value={editTemplate.pre_assessed_risk} onChange={(e) => setEditTemplate((p) => ({ ...p, pre_assessed_risk: e.target.value as StandardChangeTemplate['pre_assessed_risk'] }))} className="w-full px-3 py-2 border rounded-lg text-sm bg-white">
                      {['low', 'medium', 'high', 'very_high'].map((risk) => <option key={risk} value={risk}>{risk}</option>)}
                    </select>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        className="px-3 py-2 bg-primary text-primary-foreground rounded-lg text-sm"
                        onClick={() => changes.updateStandardTemplate(t.id, editTemplate).then(() => { setEditingTemplateId(null); load(); })}
                      >
                        {tPage('saveTemplate')}
                      </button>
                      <button type="button" className="px-3 py-2 border rounded-lg text-sm" onClick={() => setEditingTemplateId(null)}>{tPage('cancelEdit')}</button>
                    </div>
                    <div className="space-y-3">
                      {(['assessment', 'planning', 'implementation', 'review'] as const).map((phase) => {
                        const phaseTasks = (t.task_templates || [])
                          .filter((task) => task.phase === phase)
                          .slice()
                          .sort((a, b) => a.sort_order - b.sort_order || a.title.localeCompare(b.title));
                        if (phaseTasks.length === 0) return null;
                        return (
                          <div key={phase} className="space-y-1">
                            <p className="text-xs font-semibold text-gray-700">{tPage(`taskPhases.${phase}`)}</p>
                            {phaseTasks.map((task, index) => (
                              <div key={task.id} className="flex items-center justify-between gap-2 text-xs">
                                <span>{index + 1}. {task.title}{task.assignment_group_name ? ` · ${task.assignment_group_name}` : ''}</span>
                                <span className="flex gap-2">
                                  <button type="button" disabled={index === 0} className="disabled:opacity-40" onClick={() => void moveTemplateTask(t.id, phaseTasks, index, -1)}>{tPage('moveTaskUp')}</button>
                                  <button type="button" disabled={index === phaseTasks.length - 1} className="disabled:opacity-40" onClick={() => void moveTemplateTask(t.id, phaseTasks, index, 1)}>{tPage('moveTaskDown')}</button>
                                  <button type="button" className="text-red-600" onClick={() => changes.deleteTemplateTask(t.id, task.id).then(load)}>{tPage('removeTask')}</button>
                                </span>
                              </div>
                            ))}
                          </div>
                        );
                      })}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <select value={newTask.phase} onChange={(e) => setNewTask((p) => ({ ...p, phase: e.target.value as ChangeTaskPhase }))} className="px-3 py-2 border rounded-lg text-sm bg-white">
                        {(['assessment', 'planning', 'implementation', 'review'] as const).map((phase) => (
                          <option key={phase} value={phase}>{tPage(`taskPhases.${phase}`)}</option>
                        ))}
                      </select>
                      <select value={newTask.assignment_group_id} onChange={(e) => setNewTask((p) => ({ ...p, assignment_group_id: e.target.value }))} className="px-3 py-2 border rounded-lg text-sm bg-white">
                        <option value="">{tPage('anyAssignmentGroup')}</option>
                        {groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
                      </select>
                      <input value={newTask.title} onChange={(e) => setNewTask((p) => ({ ...p, title: e.target.value }))} className="col-span-2 px-3 py-2 border rounded-lg text-sm" placeholder={tPage('taskTitlePlaceholder')} />
                      <input value={newTask.description} onChange={(e) => setNewTask((p) => ({ ...p, description: e.target.value }))} className="col-span-2 px-3 py-2 border rounded-lg text-sm" placeholder={tPage('taskDescriptionPlaceholder')} />
                    </div>
                    <button
                      type="button"
                      className="px-3 py-2 border rounded-lg text-sm"
                      onClick={() => {
                        if (!newTask.title.trim()) return;
                        const nextOrder = (t.task_templates || []).filter((task) => task.phase === newTask.phase).length;
                        changes.createTemplateTask(t.id, {
                          phase: newTask.phase,
                          title: newTask.title.trim(),
                          description: newTask.description.trim() || null,
                          assignment_group_id: newTask.assignment_group_id || null,
                          sort_order: nextOrder,
                        }).then(() => {
                          setNewTask({ phase: newTask.phase, title: '', description: '', assignment_group_id: newTask.assignment_group_id });
                          load();
                        });
                      }}
                    >
                      {tPage('addTaskTemplate')}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="space-y-2">
            <select value={newTemplate.change_type_id} onChange={(e) => setNewTemplate((p) => ({ ...p, change_type_id: e.target.value }))} className="w-full px-3 py-2 border rounded-lg text-sm bg-white">
              {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            <input value={newTemplate.name} onChange={(e) => setNewTemplate((p) => ({ ...p, name: e.target.value }))} className="w-full px-3 py-2 border rounded-lg text-sm" placeholder={tPage('templateNamePlaceholder')} />
            <input value={newTemplate.category} onChange={(e) => setNewTemplate((p) => ({ ...p, category: e.target.value }))} className="w-full px-3 py-2 border rounded-lg text-sm" placeholder={tPage('categoryPlaceholder')} />
            <textarea value={newTemplate.implementation_plan_template} onChange={(e) => setNewTemplate((p) => ({ ...p, implementation_plan_template: e.target.value }))} className="w-full px-3 py-2 border rounded-lg text-sm" rows={2} placeholder={tPage('implementationTemplate')} />
            <textarea value={newTemplate.backout_plan_template} onChange={(e) => setNewTemplate((p) => ({ ...p, backout_plan_template: e.target.value }))} className="w-full px-3 py-2 border rounded-lg text-sm" rows={2} placeholder={tPage('backoutTemplate')} />
            <button onClick={() => changes.createStandardTemplate(newTemplate).then(() => { setNewTemplate((p) => ({ ...p, name: '', category: '', implementation_plan_template: '', backout_plan_template: '', test_plan_template: '' })); load(); })} className="px-3 py-2 bg-primary text-primary-foreground rounded-lg text-sm">{tPage('addTemplate')}</button>
          </div>
        </Card>

        <Card>
          <h3 className="text-sm font-semibold text-gray-900 mb-3">{tPage('cabMeetings')}</h3>
          <div className="space-y-2 mb-4">
            {meetings.map((m) => (
              <div key={m.id} className="p-2 border rounded-lg">
                <p className="text-sm font-medium">{m.title}</p>
                <p className="text-xs text-gray-500">{formatDateTime(m.scheduled_at)} • {m.status}</p>
              </div>
            ))}
          </div>
          <div className="space-y-2">
            <input value={newMeeting.title} onChange={(e) => setNewMeeting((p) => ({ ...p, title: e.target.value }))} className="w-full px-3 py-2 border rounded-lg text-sm" placeholder={tPage('meetingTitlePlaceholder')} />
            <UserDateTimeInput
              value={newMeeting.scheduled_at}
              onChange={(v) => setNewMeeting((p) => ({ ...p, scheduled_at: v }))}
              className="w-full px-3 py-2 border rounded-lg text-sm"
            />
            <button onClick={() => changes.createCabMeeting({ title: newMeeting.title, scheduled_at: new Date(newMeeting.scheduled_at).toISOString() }).then(() => { setNewMeeting({ title: '', scheduled_at: '' }); load(); })} className="px-3 py-2 bg-primary text-primary-foreground rounded-lg text-sm">{tPage('scheduleCab')}</button>
          </div>
        </Card>

        <Card>
          <h3 className="text-sm font-semibold text-gray-900 mb-3">{tPage('blackoutPeriods')}</h3>
          <div className="space-y-2 mb-4">
            {blackouts.map((b) => (
              <div key={b.id} className="p-2 border border-red-200 bg-red-50 rounded-lg">
                <p className="text-sm font-medium text-red-800">{b.name}</p>
                <p className="text-xs text-red-700">{formatDateTime(b.start_date)} → {formatDateTime(b.end_date)}</p>
              </div>
            ))}
          </div>
          <div className="space-y-2">
            <input value={newBlackout.name} onChange={(e) => setNewBlackout((p) => ({ ...p, name: e.target.value }))} className="w-full px-3 py-2 border rounded-lg text-sm" placeholder={tPage('blackoutNamePlaceholder')} />
            <UserDateTimeInput
              value={newBlackout.start_date}
              onChange={(v) => setNewBlackout((p) => ({ ...p, start_date: v }))}
              className="w-full px-3 py-2 border rounded-lg text-sm"
            />
            <UserDateTimeInput
              value={newBlackout.end_date}
              onChange={(v) => setNewBlackout((p) => ({ ...p, end_date: v }))}
              className="w-full px-3 py-2 border rounded-lg text-sm"
            />
            <input value={newBlackout.reason} onChange={(e) => setNewBlackout((p) => ({ ...p, reason: e.target.value }))} className="w-full px-3 py-2 border rounded-lg text-sm" placeholder={tPage('reasonPlaceholder')} />
            <button onClick={() => changes.createBlackout({ ...newBlackout, start_date: new Date(newBlackout.start_date).toISOString(), end_date: new Date(newBlackout.end_date).toISOString() }).then(() => { setNewBlackout({ name: '', start_date: '', end_date: '', reason: '' }); load(); })} className="px-3 py-2 bg-primary text-primary-foreground rounded-lg text-sm">{tPage('addBlackout')}</button>
          </div>
        </Card>

        <Card className="xl:col-span-2">
          <h3 className="text-sm font-semibold text-gray-900 mb-3">{tPage('riskQuestions')}</h3>
          <div className="space-y-2 mb-4 max-h-72 overflow-y-auto">
            {riskQuestions.map((q) => (
              <div key={q.id} className="p-2 border rounded-lg flex items-start gap-3">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium">{q.prompt}</p>
                  <p className="text-xs text-gray-500 mt-0.5">
                    {tPage('riskWeightLabel', { weight: Number(q.weight) })} · {tPage('sortOrderLabel', { order: q.sort_order })}
                  </p>
                </div>
                <label className="text-xs flex items-center gap-1 shrink-0">
                  <input
                    type="checkbox"
                    checked={q.is_active}
                    onChange={(e) => changes.updateRiskQuestion(q.id, { is_active: e.target.checked }).then(load)}
                  />
                  {tPage('active')}
                </label>
                <button
                  type="button"
                  className="text-xs text-red-600 shrink-0"
                  onClick={() => changes.deleteRiskQuestion(q.id).then(load)}
                >
                  {tPage('deactivate')}
                </button>
              </div>
            ))}
            {riskQuestions.length === 0 && <p className="text-sm text-gray-500">{tPage('noRiskQuestions')}</p>}
          </div>
          <div className="space-y-2">
            <input
              value={newQuestion.prompt}
              onChange={(e) => setNewQuestion((p) => ({ ...p, prompt: e.target.value }))}
              className="w-full px-3 py-2 border rounded-lg text-sm"
              placeholder={tPage('riskPromptPlaceholder')}
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                step="0.1"
                min="0.1"
                value={newQuestion.weight}
                onChange={(e) => setNewQuestion((p) => ({ ...p, weight: e.target.value }))}
                className="w-full px-3 py-2 border rounded-lg text-sm"
                placeholder={tPage('weightPlaceholder')}
              />
              <input
                type="number"
                value={newQuestion.sort_order}
                onChange={(e) => setNewQuestion((p) => ({ ...p, sort_order: e.target.value }))}
                className="w-full px-3 py-2 border rounded-lg text-sm"
                placeholder={tPage('sortOrderPlaceholder')}
              />
            </div>
            <button
              onClick={() => {
                if (!newQuestion.prompt.trim()) return;
                changes.createRiskQuestion({
                  prompt: newQuestion.prompt.trim(),
                  weight: Number(newQuestion.weight) || 1,
                  sort_order: Number(newQuestion.sort_order) || 0,
                  is_active: true,
                }).then(() => {
                  setNewQuestion({ prompt: '', weight: '1', sort_order: '0' });
                  load();
                });
              }}
              className="px-3 py-2 bg-primary text-primary-foreground rounded-lg text-sm"
            >
              {tPage('addRiskQuestion')}
            </button>
          </div>
        </Card>
      </div>
    </>
  );
}
