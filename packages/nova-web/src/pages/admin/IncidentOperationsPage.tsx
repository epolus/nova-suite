/* SPDX-License-Identifier: AGPL-3.0-only */
import { Fragment, useEffect, useState } from 'react';
import { admin, cmdb, type IncidentCategory } from '@/api/client';
import PageHeader from '@/components/PageHeader';
import Card from '@/components/Card';
import { Button } from '@/components/ui/button';
import { useTranslations } from 'use-intl';

type MatrixRow = { impact: string; urgency: string; priority: number };

type TemplateForm = {
  name: string;
  title: string;
  description: string;
  impact: string;
  urgency: string;
  category_id: string;
  service_id: string;
  configuration_item_id: string;
  assignment_group_id: string;
  opened_via: string;
  is_active: boolean;
};

const EMPTY_TEMPLATE: TemplateForm = {
  name: '',
  title: '',
  description: '',
  impact: '',
  urgency: '',
  category_id: '',
  service_id: '',
  configuration_item_id: '',
  assignment_group_id: '',
  opened_via: '',
  is_active: true,
};

const OPENED_VIA = ['phone', 'walk_in', 'email', 'ess', 'chat', 'monitoring', 'catalog', 'api', 'import'];

function templateFromRow(row: Record<string, unknown>): TemplateForm {
  return {
    name: String(row.name ?? ''),
    title: String(row.title ?? ''),
    description: String(row.description ?? ''),
    impact: String(row.impact ?? ''),
    urgency: String(row.urgency ?? ''),
    category_id: String(row.category_id ?? ''),
    service_id: String(row.service_id ?? ''),
    configuration_item_id: String(row.configuration_item_id ?? ''),
    assignment_group_id: String(row.assignment_group_id ?? ''),
    opened_via: String(row.opened_via ?? ''),
    is_active: row.is_active !== false,
  };
}

export default function IncidentOperationsPage() {
  const t = useTranslations('pages.admin.incidentOperations');
  const tActions = useTranslations('common.actions');
  const tImpact = useTranslations('impact');
  const tUrgency = useTranslations('urgency');
  const [matrix, setMatrix] = useState<MatrixRow[]>([]);
  const [rules, setRules] = useState<Array<Record<string, unknown>>>([]);
  const [templates, setTemplates] = useState<Array<Record<string, unknown>>>([]);
  const [triggerRules, setTriggerRules] = useState<Array<Record<string, unknown>>>([]);
  const [ruleName, setRuleName] = useState('');
  const [ruleGroup, setRuleGroup] = useState('');
  const [rulePriority, setRulePriority] = useState('');
  const [ruleCategory, setRuleCategory] = useState('');
  const [ruleService, setRuleService] = useState('');
  const [ruleCompany, setRuleCompany] = useState('');
  const [ruleCi, setRuleCi] = useState('');
  const [ruleChannel, setRuleChannel] = useState('');
  const [editingTemplateId, setEditingTemplateId] = useState<string | null>(null);
  const [templateForm, setTemplateForm] = useState<TemplateForm>(EMPTY_TEMPLATE);
  const [templateError, setTemplateError] = useState('');
  const [triggerName, setTriggerName] = useState('');
  const [triggerPriority, setTriggerPriority] = useState('1');
  const [triggerAction, setTriggerAction] = useState<'propose' | 'promote'>('propose');
  const [settings, setSettings] = useState({ strike_count: 3, strike_wait_days: 1, inactivity_hours: 48, auto_close_days: 7 });
  const [groups, setGroups] = useState<Array<{ id: string; name: string }>>([]);
  const [categories, setCategories] = useState<IncidentCategory[]>([]);
  const [services, setServices] = useState<Array<{ id: string; name: string }>>([]);
  const [companies, setCompanies] = useState<Array<{ id: string; name: string }>>([]);
  const [cis, setCis] = useState<Array<{ id: string; name: string }>>([]);

  const reload = () => {
    admin.priorityMatrix().then((r) => setMatrix(r.matrix)).catch(() => {});
    admin.incidentAssignmentRules().then((r) => setRules(r.rules)).catch(() => {});
    admin.incidentTemplates().then((r) => setTemplates(r.templates)).catch(() => {});
    admin.incidentSettings().then((r) => setSettings(r)).catch(() => {});
    admin.assignmentGroups().then((r) => setGroups(r.assignment_groups)).catch(() => {});
    admin.majorIncidentTriggerRules().then((r) => setTriggerRules(r.rules)).catch(() => {});
    admin.incidentCategories().then((r) => setCategories(r.categories)).catch(() => {});
    admin.services().then((r) => setServices(r.services)).catch(() => {});
    admin.companies().then((r) => setCompanies(r.companies)).catch(() => {});
    cmdb.items({ status: 'installed' }, 1, 100).then((r) => setCis(r.items.map((ci) => ({ id: ci.id, name: ci.display_name || ci.name })))).catch(() => {});
  };

  useEffect(() => { reload(); }, []);

  const groupName = (id: unknown) => groups.find((g) => g.id === id)?.name;
  const setTemplateField = <K extends keyof TemplateForm>(key: K, value: TemplateForm[K]) => {
    setTemplateForm((prev) => ({ ...prev, [key]: value }));
  };

  const saveTemplate = () => {
    const payload = {
      name: templateForm.name.trim(),
      title: templateForm.title.trim() || templateForm.name.trim(),
      description: templateForm.description.trim() || null,
      impact: templateForm.impact || null,
      urgency: templateForm.urgency || null,
      category_id: templateForm.category_id || null,
      service_id: templateForm.service_id || null,
      configuration_item_id: templateForm.configuration_item_id || null,
      assignment_group_id: templateForm.assignment_group_id || null,
      opened_via: templateForm.opened_via || null,
      is_active: templateForm.is_active,
    };
    setTemplateError('');
    const request = editingTemplateId
      ? admin.updateIncidentTemplate(editingTemplateId, payload)
      : admin.createIncidentTemplate(payload);
    request.then(() => {
      setEditingTemplateId(null);
      setTemplateForm(EMPTY_TEMPLATE);
      reload();
    }).catch((err: unknown) => {
      setTemplateError(err instanceof Error ? err.message : t('templateSaveFailed'));
    });
  };

  const fieldCls = 'border rounded px-2 py-1';

  return (
    <div className="space-y-6">
      <PageHeader title={t('title')} description={t('description')} />
      <Card>
        <h3 className="font-semibold mb-3">{t('priorityMatrix')}</h3>
        <div className="grid grid-cols-4 gap-2 text-sm">
          <span />
          {['low', 'medium', 'high'].map((u) => <span key={u} className="font-medium capitalize">{u}</span>)}
          {['low', 'medium', 'high'].map((impact) => (
            <Fragment key={impact}>
              <span className="font-medium capitalize">{impact}</span>
              {['low', 'medium', 'high'].map((urgency) => {
                const row = matrix.find((m) => m.impact === impact && m.urgency === urgency);
                return (
                  <input
                    key={`${impact}-${urgency}`}
                    type="number"
                    min={1}
                    max={5}
                    className="border rounded px-2 py-1"
                    value={row?.priority ?? 3}
                    onChange={(e) => {
                      const priority = Number(e.target.value);
                      setMatrix((prev) => {
                        const next = prev.filter((m) => !(m.impact === impact && m.urgency === urgency));
                        next.push({ impact, urgency, priority });
                        return next;
                      });
                    }}
                  />
                );
              })}
            </Fragment>
          ))}
        </div>
        <Button className="mt-3" onClick={() => admin.savePriorityMatrix(matrix)}>{t('saveMatrix')}</Button>
      </Card>
      <Card>
        <h3 className="font-semibold mb-3">{t('assignmentRules')}</h3>
        {rules.map((rule) => <p key={String(rule.id)} className="text-sm">{String(rule.name)}</p>)}
        <div className="flex gap-2 mt-2 flex-wrap">
          <input className="border rounded px-2 py-1" value={ruleName} onChange={(e) => setRuleName(e.target.value)} placeholder={t('ruleName')} />
          <select className="border rounded px-2 py-1" value={ruleGroup} onChange={(e) => setRuleGroup(e.target.value)}>
            <option value="">{t('assignmentGroup')}</option>
            {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
          <select className="border rounded px-2 py-1" value={rulePriority} onChange={(e) => setRulePriority(e.target.value)}>
            <option value="">{t('anyPriority')}</option>
            {[1, 2, 3, 4, 5].map((p) => <option key={p} value={p}>P{p}</option>)}
          </select>
          <select className="border rounded px-2 py-1" value={ruleCategory} onChange={(e) => setRuleCategory(e.target.value)}>
            <option value="">{t('anyCategory')}</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>{category.parent_name ? `${category.parent_name} / ${category.name}` : category.name}</option>
            ))}
          </select>
          <select className="border rounded px-2 py-1" value={ruleService} onChange={(e) => setRuleService(e.target.value)}>
            <option value="">{t('anyService')}</option>
            {services.map((service) => <option key={service.id} value={service.id}>{service.name}</option>)}
          </select>
          <select className="border rounded px-2 py-1" value={ruleCompany} onChange={(e) => setRuleCompany(e.target.value)}>
            <option value="">{t('anyCompany')}</option>
            {companies.map((company) => <option key={company.id} value={company.id}>{company.name}</option>)}
          </select>
          <select className="border rounded px-2 py-1" value={ruleCi} onChange={(e) => setRuleCi(e.target.value)}>
            <option value="">{t('anyCi')}</option>
            {cis.map((ci) => <option key={ci.id} value={ci.id}>{ci.name}</option>)}
          </select>
          <select className="border rounded px-2 py-1" value={ruleChannel} onChange={(e) => setRuleChannel(e.target.value)}>
            <option value="">{t('anyChannel')}</option>
            {OPENED_VIA.map((channel) => (
              <option key={channel} value={channel}>{channel}</option>
            ))}
          </select>
          <Button onClick={() => admin.createIncidentAssignmentRule({
            name: ruleName,
            assignment_group_id: ruleGroup,
            condition_priority: rulePriority ? Number(rulePriority) : null,
            condition_category_id: ruleCategory || null,
            condition_service_id: ruleService || null,
            condition_company_id: ruleCompany || null,
            condition_ci_id: ruleCi || null,
            condition_opened_via: ruleChannel || null,
          }).then(reload)}>{t('addRule')}</Button>
        </div>
      </Card>
      <Card>
        <h3 className="font-semibold mb-3">{t('templates')}</h3>
        <div className="space-y-2 mb-4">
          {templates.map((tpl) => (
            <div key={String(tpl.id)} className="flex items-start justify-between gap-3 text-sm border rounded px-3 py-2">
              <div>
                <p className="font-medium">
                  {String(tpl.name)}
                  {tpl.title ? ` · ${String(tpl.title)}` : ''}
                  {tpl.is_active === false ? ` · ${t('inactive')}` : ''}
                </p>
                <p className="text-xs text-gray-500">
                  {[
                    groupName(tpl.assignment_group_id),
                    tpl.impact ? tImpact(String(tpl.impact) as 'low' | 'medium' | 'high') : null,
                    tpl.urgency ? tUrgency(String(tpl.urgency) as 'low' | 'medium' | 'high') : null,
                    tpl.opened_via ? String(tpl.opened_via) : null,
                  ].filter(Boolean).join(' · ')}
                </p>
              </div>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setEditingTemplateId(String(tpl.id));
                    setTemplateForm(templateFromRow(tpl));
                    setTemplateError('');
                  }}
                >
                  {tActions('edit')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => admin.deleteIncidentTemplate(String(tpl.id)).then(() => {
                    if (editingTemplateId === String(tpl.id)) {
                      setEditingTemplateId(null);
                      setTemplateForm(EMPTY_TEMPLATE);
                    }
                    reload();
                  }).catch((err: unknown) => {
                    setTemplateError(err instanceof Error ? err.message : t('templateSaveFailed'));
                  })}
                >
                  {tActions('delete')}
                </Button>
              </div>
            </div>
          ))}
        </div>
        <p className="text-xs text-gray-500 mb-2">{t('templateVariableHint')}</p>
        {templateError && <p className="text-sm text-red-600 mb-2">{templateError}</p>}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
          <input className={fieldCls} value={templateForm.name} onChange={(e) => setTemplateField('name', e.target.value)} placeholder={t('templateName')} />
          <input className={fieldCls} value={templateForm.title} onChange={(e) => setTemplateField('title', e.target.value)} placeholder={t('templateTitle')} />
          <textarea className={`${fieldCls} md:col-span-2 min-h-20`} value={templateForm.description} onChange={(e) => setTemplateField('description', e.target.value)} placeholder={t('templateDescription')} />
          <select className={fieldCls} value={templateForm.assignment_group_id} onChange={(e) => setTemplateField('assignment_group_id', e.target.value)}>
            <option value="">{t('assignmentGroup')}</option>
            {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
          <select className={fieldCls} value={templateForm.opened_via} onChange={(e) => setTemplateField('opened_via', e.target.value)}>
            <option value="">{t('openedVia')}</option>
            {OPENED_VIA.map((channel) => <option key={channel} value={channel}>{channel}</option>)}
          </select>
          <select className={fieldCls} value={templateForm.impact} onChange={(e) => setTemplateField('impact', e.target.value)}>
            <option value="">{t('templateImpact')}</option>
            {['low', 'medium', 'high'].map((value) => <option key={value} value={value}>{tImpact(value as 'low' | 'medium' | 'high')}</option>)}
          </select>
          <select className={fieldCls} value={templateForm.urgency} onChange={(e) => setTemplateField('urgency', e.target.value)}>
            <option value="">{t('templateUrgency')}</option>
            {['low', 'medium', 'high'].map((value) => <option key={value} value={value}>{tUrgency(value as 'low' | 'medium' | 'high')}</option>)}
          </select>
          <select className={fieldCls} value={templateForm.category_id} onChange={(e) => setTemplateField('category_id', e.target.value)}>
            <option value="">{t('anyCategory')}</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>{category.parent_name ? `${category.parent_name} / ${category.name}` : category.name}</option>
            ))}
          </select>
          <select className={fieldCls} value={templateForm.service_id} onChange={(e) => setTemplateField('service_id', e.target.value)}>
            <option value="">{t('anyService')}</option>
            {services.map((service) => <option key={service.id} value={service.id}>{service.name}</option>)}
          </select>
          <select className={fieldCls} value={templateForm.configuration_item_id} onChange={(e) => setTemplateField('configuration_item_id', e.target.value)}>
            <option value="">{t('anyCi')}</option>
            {cis.map((ci) => <option key={ci.id} value={ci.id}>{ci.name}</option>)}
          </select>
          <label className="flex items-center gap-2 text-sm px-1">
            <input type="checkbox" checked={templateForm.is_active} onChange={(e) => setTemplateField('is_active', e.target.checked)} />
            {t('templateActive')}
          </label>
        </div>
        <div className="flex gap-2 mt-3">
          <Button onClick={saveTemplate} disabled={!templateForm.name.trim()}>
            {editingTemplateId ? t('saveTemplate') : t('addTemplate')}
          </Button>
          {editingTemplateId && (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setEditingTemplateId(null);
                setTemplateForm(EMPTY_TEMPLATE);
                setTemplateError('');
              }}
            >
              {tActions('cancel')}
            </Button>
          )}
        </div>
      </Card>
      <Card>
        <h3 className="font-semibold mb-3">{t('triggerRules')}</h3>
        {triggerRules.map((rule) => <p key={String(rule.id)} className="text-sm">{String(rule.name)} · {String(rule.action)}</p>)}
        <div className="flex gap-2 mt-2 flex-wrap">
          <input className="border rounded px-2 py-1" value={triggerName} onChange={(e) => setTriggerName(e.target.value)} placeholder={t('ruleName')} />
          <select className="border rounded px-2 py-1" value={triggerPriority} onChange={(e) => setTriggerPriority(e.target.value)}>
            {[1, 2, 3, 4, 5].map((p) => <option key={p} value={p}>P{p}</option>)}
          </select>
          <select className="border rounded px-2 py-1" value={triggerAction} onChange={(e) => setTriggerAction(e.target.value as 'propose' | 'promote')}>
            <option value="propose">{t('propose')}</option>
            <option value="promote">{t('promote')}</option>
          </select>
          <Button onClick={() => admin.createMajorIncidentTriggerRule({
            name: triggerName,
            condition_priority: Number(triggerPriority),
            action: triggerAction,
          }).then(reload)}>{t('addRule')}</Button>
        </div>
      </Card>
      <Card>
        <h3 className="font-semibold mb-3">{t('settings')}</h3>
        <div className="grid grid-cols-2 gap-2 text-sm">
          <label>{t('strikeCount')}<input className="border rounded px-2 py-1 ml-2" type="number" value={settings.strike_count} onChange={(e) => setSettings({ ...settings, strike_count: Number(e.target.value) })} /></label>
          <label>{t('strikeWaitDays')}<input className="border rounded px-2 py-1 ml-2" type="number" value={settings.strike_wait_days} onChange={(e) => setSettings({ ...settings, strike_wait_days: Number(e.target.value) })} /></label>
          <label>{t('inactivityHours')}<input className="border rounded px-2 py-1 ml-2" type="number" value={settings.inactivity_hours} onChange={(e) => setSettings({ ...settings, inactivity_hours: Number(e.target.value) })} /></label>
        </div>
        <Button className="mt-3" onClick={() => admin.saveIncidentSettings(settings)}>{t('saveSettings')}</Button>
      </Card>
    </div>
  );
}
