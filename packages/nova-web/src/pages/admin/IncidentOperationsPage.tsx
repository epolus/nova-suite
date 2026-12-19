/* SPDX-License-Identifier: AGPL-3.0-only */
import { Fragment, useEffect, useState } from 'react';
import { admin, cmdb, type IncidentCategory } from '@/api/client';
import PageHeader from '@/components/PageHeader';
import Card from '@/components/Card';
import { Button } from '@/components/ui/button';
import { useTranslations } from 'use-intl';

type MatrixRow = { impact: string; urgency: string; priority: number };

export default function IncidentOperationsPage() {
  const t = useTranslations('pages.admin.incidentOperations');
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
  const [templateName, setTemplateName] = useState('');
  const [templateTitle, setTemplateTitle] = useState('');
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
            {['phone', 'walk_in', 'email', 'ess', 'chat', 'monitoring', 'catalog', 'api', 'import'].map((channel) => (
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
        {templates.map((tpl) => <p key={String(tpl.id)} className="text-sm">{String(tpl.name)}</p>)}
        <div className="flex gap-2 mt-2">
          <input className="border rounded px-2 py-1" value={templateName} onChange={(e) => setTemplateName(e.target.value)} placeholder={t('templateName')} />
          <input className="border rounded px-2 py-1" value={templateTitle} onChange={(e) => setTemplateTitle(e.target.value)} placeholder={t('templateTitle')} />
          <Button onClick={() => admin.createIncidentTemplate({ name: templateName, title: templateTitle || templateName }).then(reload)}>{t('addTemplate')}</Button>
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
