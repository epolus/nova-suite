/* SPDX-License-Identifier: AGPL-3.0-only */
import { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'use-intl';
import { useLocaleContext } from '../../context/LocaleContext';
import { admin as adminApi } from '../../api/client';
import type {
  AssignmentGroupItem,
  AdminUser,
  NotificationEmailFooter,
  NotificationRule,
  NotificationWebhook,
  NotificationWebhookChannel,
} from '../../api/client';
import PageHeader from '../../components/PageHeader';
import Spinner from '../../components/Spinner';
import NotificationForm from './notifications/NotificationForm';
import NotificationList from './notifications/NotificationList';
import WebhookConfigSection from './notifications/WebhookConfigSection';
import FooterConfigSection from './notifications/FooterConfigSection';
import {
  TEMPLATE_LOCALES,
  getTemplatesFromRule,
  isTemplateLocale,
  type TemplateLocale,
  type NotificationRuleForm,
} from './notifications/constants';

export default function NotificationConfigPage() {
  const t = useTranslations('pages.admin.notificationConfig');
  const tLang = useTranslations('common.language');
  const { locale } = useLocaleContext();

  const emptyForm = useMemo((): NotificationRuleForm => ({
    name: '',
    description: '',
    entity_type: 'incident',
    trigger_key: 'incident.assigned',
    recipient_type: 'assignee',
    recipient_user_id: null,
    recipient_group_id: null,
    channels: ['in_app'],
    email_footer_mode: 'tenant_default',
    email_footer_id: null,
    templates: [
      {
        locale: 'en',
        title_template: t('defaultTitleTemplate'),
        body_template: t('defaultBodyTemplate'),
        body_html_template: null,
      },
    ],
    sort_order: 100,
  }), [t]);

  const [rules, setRules] = useState<NotificationRule[]>([]);
  const [webhooks, setWebhooks] = useState<NotificationWebhook[]>([]);
  const [footers, setFooters] = useState<NotificationEmailFooter[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [groups, setGroups] = useState<AssignmentGroupItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState<NotificationRuleForm>(emptyForm);
  const [recipientLanguage, setRecipientLanguage] = useState<TemplateLocale>(
    isTemplateLocale(locale) ? locale : 'en',
  );
  const [activeTemplateLocale, setActiveTemplateLocale] = useState<TemplateLocale>(
    isTemplateLocale(locale) ? locale : 'en',
  );

  const load = () => {
    Promise.all([
      adminApi.notificationRules(),
      adminApi.notificationWebhooks().catch(() => ({ notification_webhooks: [] as NotificationWebhook[] })),
      adminApi.notificationEmailFooters().catch(() => ({ notification_email_footers: [] as NotificationEmailFooter[] })),
      adminApi.users(),
      adminApi.assignmentGroups(),
    ])
      .then(([rRes, wRes, fRes, uRes, gRes]) => {
        setRules(rRes.notification_rules);
        setWebhooks(wRes.notification_webhooks);
        setFooters(fRes.notification_email_footers);
        setUsers(uRes.users);
        setGroups(gRes.assignment_groups.filter((g) => g.is_active));
        setLoading(false);
      })
      .catch(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const isFormOpen = creating || editing !== null;

  const startCreate = () => {
    setCreating(true);
    setEditing(null);
    setForm({ ...emptyForm });
    setActiveTemplateLocale(recipientLanguage);
  };

  const startEdit = (rule: NotificationRule) => {
    setCreating(false);
    setEditing(rule.id);
    setForm({
      id: rule.id,
      name: rule.name,
      description: rule.description || '',
      entity_type: rule.entity_type,
      trigger_key: rule.trigger_key,
      recipient_type: rule.recipient_type,
      recipient_user_id: rule.recipient_user_id,
      recipient_group_id: rule.recipient_group_id,
      channels: rule.channels?.length ? rule.channels : ['in_app'],
      templates: getTemplatesFromRule(rule),
      email_footer_mode: rule.email_footer_mode || 'tenant_default',
      email_footer_id: rule.email_footer_id || null,
      sort_order: rule.sort_order,
    });
    setActiveTemplateLocale(recipientLanguage);
  };

  const cancelEdit = () => {
    setCreating(false);
    setEditing(null);
    setForm({ ...emptyForm });
    setActiveTemplateLocale(recipientLanguage);
  };

  const selectRecipientLanguage = (next: TemplateLocale) => {
    setRecipientLanguage(next);
    setActiveTemplateLocale(next);
  };

  const save = async () => {
    if (!form.name || !form.trigger_key || !form.recipient_type) return;
    if (form.templates.length === 0) return;
    if (form.templates.some((template) => !template.title_template.trim())) return;
    if (form.channels.includes('email') && form.templates.some((template) => !template.body_template?.trim())) return;
    setSaving(true);
    try {
      const payload: Partial<NotificationRule> = {
        name: form.name,
        description: form.description || null,
        entity_type: form.entity_type || 'incident',
        trigger_key: form.trigger_key,
        recipient_type: form.recipient_type,
        recipient_user_id: form.recipient_user_id || null,
        recipient_group_id: form.recipient_group_id || null,
        channels: form.channels,
        templates: form.templates.map((template) => ({
          locale: template.locale,
          title_template: template.title_template,
          body_template: template.body_template || null,
          body_html_template: template.body_html_template || null,
        })),
        title_template: (form.templates.find((template) => template.locale === 'en') || form.templates[0])?.title_template || '',
        body_template: (form.templates.find((template) => template.locale === 'en') || form.templates[0])?.body_template || null,
        email_footer_mode: form.email_footer_mode,
        email_footer_id: form.email_footer_mode === 'specific' ? form.email_footer_id : null,
        sort_order: form.sort_order ?? 100,
      };
      if (creating) await adminApi.createNotificationRule(payload);
      if (editing) await adminApi.updateNotificationRule(editing, payload);
      await load();
      cancelEdit();
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (rule: NotificationRule) => {
    await adminApi.updateNotificationRule(rule.id, { is_active: !rule.is_active });
    await load();
  };

  const remove = async (rule: NotificationRule) => {
    if (!confirm(t('confirmDelete', { name: rule.name }))) return;
    await adminApi.deleteNotificationRule(rule.id);
    await load();
  };

  const testRule = async (rule: NotificationRule) => {
    const entityIdInput = prompt(t('testEntityIdPrompt', { entityType: rule.entity_type }));
    await adminApi.testNotificationRule(rule.id, { entity_id: entityIdInput || undefined });
    alert(t('testStarted'));
  };

  const createWebhook = async (data: {
    channel: NotificationWebhookChannel;
    name: string;
    webhook_url: string;
    reply_channel_id?: string | null;
    api_token?: string | null;
    signing_secret?: string | null;
  }) => {
    setSaving(true);
    try {
      await adminApi.createNotificationWebhook(data);
      await load();
    } finally {
      setSaving(false);
    }
  };

  const toggleWebhookActive = async (webhook: NotificationWebhook) => {
    await adminApi.updateNotificationWebhook(webhook.id, { is_active: !webhook.is_active });
    await load();
  };

  const testWebhook = async (webhook: NotificationWebhook) => {
    await adminApi.testNotificationWebhook(webhook.id);
    alert(t('webhookTestOk'));
  };

  const removeWebhook = async (webhook: NotificationWebhook) => {
    if (!confirm(t('confirmDeleteWebhook', { name: webhook.name }))) return;
    await adminApi.deleteNotificationWebhook(webhook.id);
    await load();
  };

  if (loading) return <Spinner />;

  return (
    <>
      <PageHeader
        title={t('title')}
        description={t('description')}
        action={!isFormOpen ? (
          <button
            onClick={startCreate}
            className="px-4 py-2.5 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors"
          >
            {t('newRule')}
          </button>
        ) : undefined}
      />

      <div className="mb-6 rounded-lg border border-gray-200 bg-white p-4">
        <label className="block text-sm font-medium text-gray-700 mb-1" htmlFor="recipient-language">
          {t('recipientLanguage')}
        </label>
        <p className="text-xs text-gray-500 mb-2">{t('recipientLanguageHint')}</p>
        <select
          id="recipient-language"
          value={recipientLanguage}
          onChange={(event) => {
            const next = event.target.value;
            if (isTemplateLocale(next)) selectRecipientLanguage(next);
          }}
          className="w-full md:w-72 px-3 py-2 border border-gray-300 rounded-lg text-sm outline-hidden focus:ring-2 focus:ring-ring bg-white"
        >
          {TEMPLATE_LOCALES.map((templateLocale) => (
            <option key={templateLocale} value={templateLocale}>{tLang(templateLocale)}</option>
          ))}
        </select>
      </div>

      {isFormOpen && (
        <NotificationForm
          form={form}
          setForm={setForm}
          creating={creating}
          saving={saving}
          users={users}
          groups={groups}
          footers={footers}
          activeTemplateLocale={activeTemplateLocale}
          setActiveTemplateLocale={setActiveTemplateLocale}
          onSave={save}
          onCancel={cancelEdit}
        />
      )}

      {!isFormOpen && (
        <NotificationList
          rules={rules}
          recipientLanguage={recipientLanguage}
          onTest={testRule}
          onEdit={startEdit}
          onToggleActive={toggleActive}
          onDelete={remove}
        />
      )}

      {!isFormOpen && (
        <FooterConfigSection
          footers={footers}
          recipientLanguage={recipientLanguage}
          onRecipientLanguageChange={selectRecipientLanguage}
          saving={saving}
          onCreate={async (data) => {
            setSaving(true);
            try {
              await adminApi.createNotificationEmailFooter(data);
              await load();
            } catch (err) {
              alert(err instanceof Error ? err.message : String(err));
            } finally {
              setSaving(false);
            }
          }}
          onUpdate={async (footer, data) => {
            try {
              await adminApi.updateNotificationEmailFooter(footer.id, data);
              await load();
            } catch (err) {
              alert(err instanceof Error ? err.message : String(err));
            }
          }}
          onDelete={async (footer) => {
            if (!confirm(t('confirmDeleteFooter', { name: footer.name }))) return;
            try {
              await adminApi.deleteNotificationEmailFooter(footer.id);
              await load();
            } catch (err) {
              alert(err instanceof Error ? err.message : String(err));
            }
          }}
        />
      )}

      {!isFormOpen && (
        <WebhookConfigSection
          webhooks={webhooks}
          saving={saving}
          onCreate={createWebhook}
          onToggleActive={toggleWebhookActive}
          onTest={testWebhook}
          onDelete={removeWebhook}
        />
      )}
    </>
  );
}
