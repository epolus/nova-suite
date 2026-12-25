/* SPDX-License-Identifier: AGPL-3.0-only */
import { log } from '@temporalio/activity';
import {
  appendEmailFooter,
  normalizeLocale,
  renderEmailFooter,
  renderNotificationTemplate,
  resolveRecipientLocale,
  resolveTemplateForLocale as resolveSharedTemplateForLocale,
  toPlainTextFromHtml,
  type EmailFooterMode,
  type EmailFooterTemplate,
} from '@nova-suite/shared';
import { withTenantContext } from '../db';
import { getEmailProvider } from './email-provider';
import {
  loadTenantWebhookTargets,
  persistWebhookChatThreads,
  postLoadedWebhookTargets,
  type LoadedWebhookTarget,
} from './webhook-dispatcher';
import type { NotificationWebhookMessage } from '@nova-suite/shared';
import { loadTenantDefaultLocale } from './notification-locale';

export interface NotificationDispatchInput {
  tenantId: string;
  entityType: 'incident' | 'request' | 'change' | 'problem' | 'knowledge' | 'major_incident' | 'alert';
  triggerKey: string;
  entityId: string;
  actorUserId?: string | null;
}

type NotificationRuleChannel = 'in_app' | 'email' | 'slack' | 'teams';
type NotificationRuleTemplate = {
  locale: string;
  title_template: string;
  body_template: string | null;
  body_html_template: string | null;
};

type NotificationRuleRow = {
  id: string;
  recipient_type: string;
  recipient_user_id: string | null;
  recipient_group_id: string | null;
  channels: NotificationRuleChannel[] | null;
  title_template: string | null;
  body_template: string | null;
  email_footer_mode: EmailFooterMode | null;
  email_footer_id: string | null;
};

type RecipientRow = {
  id: string;
  email: string;
  preferred_language: string | null;
  locale_preference: string | null;
};

const EMAIL_IDEMPOTENCY_WINDOW_MINUTES = 15;

function renderTemplate(template: string, vars: Record<string, string>, htmlEscape = false): string {
  return renderNotificationTemplate(template, vars, htmlEscape);
}

function resolveTemplateForLocale(
  templates: NotificationRuleTemplate[],
  requestedLocale: string,
): { locale: string; template: NotificationRuleTemplate } {
  if (templates.length === 0) {
    return {
      locale: 'en',
      template: {
        locale: 'en',
        title_template: '',
        body_template: null,
        body_html_template: null,
      },
    };
  }
  return resolveSharedTemplateForLocale(templates, requestedLocale);
}

type PendingEmail = {
  deliveryId: string;
  to: string;
  subject: string;
  text: string | null;
  html: string | null;
};

type PendingWebhook = {
  targets: LoadedWebhookTarget[];
  message: NotificationWebhookMessage;
  incident?: { entityId: string; entityNumber: string };
};

export async function dispatchConfiguredNotifications(input: NotificationDispatchInput): Promise<number> {
  const prepared = await withTenantContext(input.tenantId, async (client) => {
    const pendingEmails: PendingEmail[] = [];
    const pendingWebhooks: PendingWebhook[] = [];

    let entity: Record<string, string | null> | null = null;
    if (input.entityType === 'incident') {
      const r = await client.query(
        `SELECT i.id, i.number, i.title, i.caller_id, i.assigned_to, i.assignment_group_id, ag.manager_id AS assignment_group_manager_id
         FROM incidents i
         LEFT JOIN assignment_groups ag ON ag.id = i.assignment_group_id
         WHERE i.id = $1::uuid`,
        [input.entityId],
      );
      entity = (r.rows[0] as Record<string, string | null>) || null;
    } else if (input.entityType === 'request') {
      const r = await client.query(
        `SELECT r.id, r.number, si.name AS title, r.requester_id, r.requested_for
         FROM requests r
         JOIN service_items si ON si.id = r.service_item_id
         WHERE r.id = $1::uuid`,
        [input.entityId],
      );
      entity = (r.rows[0] as Record<string, string | null>) || null;
    } else if (input.entityType === 'change') {
      const r = await client.query(
        `SELECT c.id, c.number, c.title, c.requested_by, c.assigned_to, c.assignment_group_id, ag.manager_id AS assignment_group_manager_id
         FROM changes c
         LEFT JOIN assignment_groups ag ON ag.id = c.assignment_group_id
         WHERE c.id = $1::uuid`,
        [input.entityId],
      );
      entity = (r.rows[0] as Record<string, string | null>) || null;
    } else if (input.entityType === 'problem') {
      const r = await client.query(
        `SELECT p.id, p.number, p.title, p.reported_by, p.assigned_to, p.assignment_group_id, ag.manager_id AS assignment_group_manager_id
         FROM problems p
         LEFT JOIN assignment_groups ag ON ag.id = p.assignment_group_id
         WHERE p.id = $1::uuid`,
        [input.entityId],
      );
      entity = (r.rows[0] as Record<string, string | null>) || null;
    } else if (input.entityType === 'knowledge') {
      const r = await client.query(
        `SELECT a.id, a.number, a.title, a.author_id, a.assignment_group_id, ag.manager_id AS assignment_group_manager_id
         FROM knowledge_articles a
         LEFT JOIN assignment_groups ag ON ag.id = a.assignment_group_id
         WHERE a.id = $1::uuid`,
        [input.entityId],
      );
      entity = (r.rows[0] as Record<string, string | null>) || null;
    } else if (input.entityType === 'alert') {
      const r = await client.query(
        `SELECT a.id, a.number, a.title, ci.supported_by AS assignment_group_id, ag.manager_id AS assignment_group_manager_id
         FROM alerts a
         LEFT JOIN configuration_items ci ON ci.id = a.configuration_item_id
         LEFT JOIN assignment_groups ag ON ag.id = ci.supported_by
         WHERE a.id = $1::uuid`,
        [input.entityId],
      );
      entity = (r.rows[0] as Record<string, string | null>) || null;
    } else if (input.entityType === 'major_incident') {
      const r = await client.query(
        `SELECT id::text AS id, number, title, created_by
         FROM major_incidents
         WHERE id = $1::uuid`,
        [input.entityId],
      );
      entity = (r.rows[0] as Record<string, string | null>) || null;
    }
    if (!entity) {
      log.warn('Notification dispatch skipped: entity not found', {
        entityType: input.entityType,
        entityId: input.entityId,
        triggerKey: input.triggerKey,
      });
      return null;
    }

    const tenantDefaultLocale = await loadTenantDefaultLocale(client);

    const rulesRes = await client.query(
      `SELECT id, recipient_type, recipient_user_id, recipient_group_id, channels, title_template, body_template,
              email_footer_mode, email_footer_id
       FROM notification_rules
       WHERE tenant_id = current_tenant_id()
         AND entity_type = $1
         AND trigger_key = $2
         AND is_active = true
       ORDER BY sort_order, created_at`,
      [input.entityType, input.triggerKey],
    );
    const rules = rulesRes.rows as NotificationRuleRow[];
    if (rules.length === 0) {
      log.warn('Notification dispatch: no active rules for trigger', {
        entityType: input.entityType,
        entityId: input.entityId,
        triggerKey: input.triggerKey,
      });
      return null;
    }

    const ruleIds = rules.map((rule) => rule.id);
    const templateRes = await client.query<{
      notification_rule_id: string;
      locale: string;
      title_template: string;
      body_template: string | null;
      body_html_template: string | null;
    }>(
      `SELECT notification_rule_id, locale, title_template, body_template, body_html_template
       FROM notification_rule_templates
       WHERE tenant_id = current_tenant_id()
         AND notification_rule_id = ANY($1::uuid[])`,
      [ruleIds],
    );
    const defaultFooterRes = await client.query<{ id: string }>(
      `SELECT id
       FROM notification_email_footers
       WHERE tenant_id = current_tenant_id()
         AND is_default = true
         AND is_active = true
       LIMIT 1`,
    );
    const defaultFooterId = defaultFooterRes.rows[0]?.id || null;
    const specificFooterIds = rules
      .filter((rule) => rule.email_footer_mode === 'specific' && rule.email_footer_id)
      .map((rule) => rule.email_footer_id as string);
    const footerIds = Array.from(new Set([
      ...(defaultFooterId ? [defaultFooterId] : []),
      ...specificFooterIds,
    ]));
    const footerTemplatesById = new Map<string, EmailFooterTemplate[]>();
    if (footerIds.length > 0) {
      const footerTemplateRes = await client.query<EmailFooterTemplate & { footer_id: string }>(
        `SELECT footer_id, locale, body_text, body_html
         FROM notification_email_footer_templates
         WHERE tenant_id = current_tenant_id()
           AND footer_id = ANY($1::uuid[])`,
        [footerIds],
      );
      for (const row of footerTemplateRes.rows) {
        const list = footerTemplatesById.get(row.footer_id) || [];
        list.push({ locale: row.locale, body_text: row.body_text, body_html: row.body_html });
        footerTemplatesById.set(row.footer_id, list);
      }
    }

    const templatesByRule = new Map<string, NotificationRuleTemplate[]>();
    for (const row of templateRes.rows) {
      const list = templatesByRule.get(row.notification_rule_id) || [];
      list.push({
        locale: row.locale,
        title_template: row.title_template,
        body_template: row.body_template,
        body_html_template: row.body_html_template,
      });
      templatesByRule.set(row.notification_rule_id, list);
    }

    const vars = {
      entity_number: String(entity.number || ''),
      entity_title: String(entity.title || ''),
      incident_number: String(entity.number || ''),
      incident_title: String(entity.title || ''),
      request_number: String(entity.number || ''),
      request_title: String(entity.title || ''),
      change_number: String(entity.number || ''),
      change_title: String(entity.title || ''),
      problem_number: String(entity.number || ''),
      problem_title: String(entity.title || ''),
      knowledge_number: String(entity.number || ''),
      knowledge_title: String(entity.title || ''),
      major_incident_number: String(entity.number || ''),
      major_incident_title: String(entity.title || ''),
      alert_number: String(entity.number || ''),
      alert_title: String(entity.title || ''),
    };

    let inserted = 0;
    let emailQueued = 0;
    let emailSuppressedByIdempotency = 0;
    let localeFallbackCount = 0;
    for (const rule of rules) {
      const recipients = new Set<string>();
      const recipientType = String(rule.recipient_type);

      if (recipientType === 'caller' && entity.caller_id) recipients.add(entity.caller_id);
      if (recipientType === 'assignee' && entity.assigned_to) recipients.add(entity.assigned_to);
      if (recipientType === 'requester' && entity.requester_id) recipients.add(entity.requester_id);
      if (recipientType === 'requested_for' && entity.requested_for) recipients.add(entity.requested_for);
      if (recipientType === 'requested_by' && entity.requested_by) recipients.add(entity.requested_by);
      if (recipientType === 'reported_by' && entity.reported_by) recipients.add(entity.reported_by);
      if (recipientType === 'author' && entity.author_id) recipients.add(entity.author_id);
      if (recipientType === 'assignment_group_manager' && entity.assignment_group_manager_id) recipients.add(entity.assignment_group_manager_id);
      if (recipientType === 'specific_user' && rule.recipient_user_id) recipients.add(rule.recipient_user_id);
      if (recipientType === 'assignment_group_members') {
        const groupId = rule.recipient_group_id || entity.assignment_group_id;
        if (groupId) {
          const membersRes = await client.query(
            `SELECT user_id
             FROM assignment_group_members
             WHERE tenant_id = current_tenant_id()
               AND group_id = $1::uuid`,
            [groupId],
          );
          for (const m of membersRes.rows as Array<{ user_id: string }>) recipients.add(m.user_id);
        }
      }
      if (recipientType === 'role_major_incident_manager' || recipientType === 'role_fulfiller') {
        const roleName = recipientType === 'role_major_incident_manager' ? 'major_incident_manager' : 'fulfiller';
        const uidRes = await client.query<{ user_id: string }>(
          `SELECT DISTINCT uid AS user_id FROM (
             SELECT ur.user_id AS uid
             FROM user_roles ur
             JOIN roles r ON r.id = ur.role_id AND r.tenant_id = ur.tenant_id
             WHERE ur.tenant_id = current_tenant_id() AND r.name = $1
             UNION
             SELECT agm.user_id AS uid
             FROM assignment_group_members agm
             JOIN assignment_group_roles agr ON agr.group_id = agm.group_id AND agr.tenant_id = agm.tenant_id
             JOIN roles r ON r.id = agr.role_id AND r.tenant_id = agr.tenant_id
             WHERE agm.tenant_id = current_tenant_id() AND r.name = $1
           ) u`,
          [roleName],
        );
        for (const row of uidRes.rows) recipients.add(row.user_id);
      }

      if (input.actorUserId) recipients.delete(input.actorUserId);

      const channelSet = new Set<NotificationRuleChannel>((rule.channels || ['in_app']) as NotificationRuleChannel[]);
      const localizedTemplates = templatesByRule.get(rule.id) || [{
        locale: 'en',
        title_template: String(rule.title_template || ''),
        body_template: rule.body_template,
        body_html_template: null,
      }];

      const webhookChannels = (['slack', 'teams'] as const).filter((c) => channelSet.has(c));
      if (webhookChannels.length > 0) {
        const webhookResolved = resolveTemplateForLocale(localizedTemplates, tenantDefaultLocale || 'en');
        const webhookSubject = renderTemplate(String(webhookResolved.template.title_template || ''), vars).trim()
          || `${input.entityType} ${vars.entity_number} update`;
        const webhookBody = webhookResolved.template.body_template
          ? renderTemplate(webhookResolved.template.body_template, vars)
          : vars.entity_title;
        const incidentRef = input.entityType === 'incident' && vars.entity_number
          ? { entityId: input.entityId, entityNumber: vars.entity_number }
          : undefined;
        const targets = await loadTenantWebhookTargets(client, [...webhookChannels], incidentRef);
        pendingWebhooks.push({
          targets,
          message: { title: webhookSubject, text: webhookBody || webhookSubject },
          incident: incidentRef,
        });
      }

      const needsUserChannels = channelSet.has('in_app') || channelSet.has('email');
      if (!needsUserChannels || recipients.size === 0) continue;

      const recipientIds = Array.from(recipients);
      const recipientRes = await client.query<RecipientRow>(
        `SELECT u.id, u.email, u.preferred_language, up.value->>'value' AS locale_preference
         FROM users u
         LEFT JOIN user_preferences up
           ON up.tenant_id = current_tenant_id()
          AND up.user_id = u.id
          AND up.scope = 'ui:locale'
         WHERE u.tenant_id = current_tenant_id()
           AND u.id = ANY($1::uuid[])`,
        [recipientIds],
      );

      for (const recipient of recipientRes.rows) {
        const recipientLocale = resolveRecipientLocale(recipient, tenantDefaultLocale);
        const resolved = resolveTemplateForLocale(localizedTemplates, recipientLocale);
        if (resolved.locale !== normalizeLocale(recipientLocale)) localeFallbackCount += 1;
        const subject = renderTemplate(String(resolved.template.title_template || ''), vars).trim()
          || `${input.entityType} ${vars.entity_number} update`;
        const textBody = resolved.template.body_template
          ? renderTemplate(resolved.template.body_template, vars, false)
          : null;
        const htmlBody = resolved.template.body_html_template
          ? renderTemplate(resolved.template.body_html_template, vars, true)
          : null;

        const footerMode = rule.email_footer_mode || 'tenant_default';
        const footerId = footerMode === 'none'
          ? null
          : footerMode === 'specific'
            ? rule.email_footer_id
            : defaultFooterId;
        const footer = footerId
          ? renderEmailFooter(footerTemplatesById.get(footerId) || [], recipientLocale, vars)
          : null;
        const emailed = appendEmailFooter({ bodyText: textBody, bodyHtml: htmlBody, footer });

        if (channelSet.has('in_app')) {
          const inAppInsert = await client.query(
            `INSERT INTO notifications (tenant_id, user_id, type, title, body, entity_type, entity_id)
             SELECT current_tenant_id(), $1::uuid, 'workflow', $2, $3, $4, $5::uuid
             WHERE NOT EXISTS (
               SELECT 1 FROM notifications
               WHERE tenant_id = current_tenant_id()
                 AND user_id = $1::uuid
                 AND type = 'workflow'
                 AND title = $2
                 AND entity_type = $4
                 AND entity_id = $5::uuid
                 AND created_at > now() - make_interval(mins => $6::int)
             )`,
            [recipient.id, subject, textBody, input.entityType, input.entityId, EMAIL_IDEMPOTENCY_WINDOW_MINUTES],
          );
          if ((inAppInsert.rowCount ?? 0) > 0) inserted += 1;
        }

        if (channelSet.has('email')) {
          const dedupeRes = await client.query<{ count: string }>(
            `SELECT count(*)::text AS count
             FROM notification_email_deliveries
             WHERE tenant_id = current_tenant_id()
               AND notification_rule_id = $1::uuid
               AND recipient_user_id = $2::uuid
               AND entity_type = $3
               AND entity_id = $4::uuid
               AND trigger_key = $5
               AND status IN ('queued', 'sent')
               AND created_at > now() - make_interval(mins => $6::int)`,
            [rule.id, recipient.id, input.entityType, input.entityId, input.triggerKey, EMAIL_IDEMPOTENCY_WINDOW_MINUTES],
          );
          if (Number.parseInt(dedupeRes.rows[0]?.count || '0', 10) > 0) {
            emailSuppressedByIdempotency += 1;
            continue;
          }

          const deliveryInsertRes = await client.query<{ id: string }>(
            `INSERT INTO notification_email_deliveries (
              tenant_id, notification_rule_id, recipient_user_id, recipient_email, recipient_locale,
              entity_type, entity_id, trigger_key, template_locale,
              subject, body_text, body_html, status, provider
            ) VALUES (
              current_tenant_id(), $1::uuid, $2::uuid, $3, $4, $5, $6::uuid, $7, $8, $9, $10, $11, 'queued', 'smtp'
            )
            RETURNING id`,
            [
              rule.id,
              recipient.id,
              recipient.email,
              recipientLocale,
              input.entityType,
              input.entityId,
              input.triggerKey,
              resolved.locale,
              subject,
              emailed.bodyText,
              emailed.bodyHtml,
            ],
          );
          const deliveryId = deliveryInsertRes.rows[0]?.id;
          if (!deliveryId) continue;
          emailQueued += 1;
          pendingEmails.push({
            deliveryId,
            to: recipient.email,
            subject,
            text: emailed.bodyText || (emailed.bodyHtml ? toPlainTextFromHtml(emailed.bodyHtml) : null),
            html: emailed.bodyHtml,
          });
        }
      }
    }

    return {
      inserted,
      emailQueued,
      emailSuppressedByIdempotency,
      localeFallbackCount,
      pendingEmails,
      pendingWebhooks,
      ruleCount: rules.length,
    };
  });
  if (!prepared) return 0;

  let emailSent = 0;
  let emailFailed = 0;
  let webhookAttempted = 0;
  let webhookSent = 0;
  let webhookFailed = 0;
  const emailProvider = getEmailProvider();
  const emailOutcomes: Array<{ deliveryId: string; accepted: boolean; providerMessageId?: string | null; error?: string | null }> = [];
  for (const pending of prepared.pendingEmails) {
    const emailResult = await emailProvider.send({
      to: pending.to,
      subject: pending.subject,
      text: pending.text,
      html: pending.html,
    });
    emailOutcomes.push({
      deliveryId: pending.deliveryId,
      accepted: emailResult.accepted,
      providerMessageId: emailResult.providerMessageId,
      error: emailResult.error,
    });
    if (emailResult.accepted) emailSent += 1;
    else emailFailed += 1;
  }

  const webhookPersists: Array<{ results: Awaited<ReturnType<typeof postLoadedWebhookTargets>>; incident?: PendingWebhook['incident'] }> = [];
  for (const pending of prepared.pendingWebhooks) {
    const webhookResults = await postLoadedWebhookTargets(pending.targets, pending.message);
    webhookAttempted += webhookResults.length;
    webhookSent += webhookResults.filter((r) => r.ok).length;
    webhookFailed += webhookResults.filter((r) => !r.ok).length;
    webhookPersists.push({ results: webhookResults, incident: pending.incident });
  }

  if (emailOutcomes.length > 0 || webhookPersists.length > 0) {
    await withTenantContext(input.tenantId, async (client) => {
      for (const outcome of emailOutcomes) {
        if (outcome.accepted) {
          await client.query(
            `UPDATE notification_email_deliveries
             SET status = 'sent', provider_message_id = $2, sent_at = now(), updated_at = now()
             WHERE id = $1::uuid`,
            [outcome.deliveryId, outcome.providerMessageId],
          );
        } else {
          await client.query(
            `UPDATE notification_email_deliveries
             SET status = 'failed', retry_count = retry_count + 1, last_error = $2, updated_at = now()
             WHERE id = $1::uuid`,
            [outcome.deliveryId, outcome.error || 'email send failed'],
          );
        }
      }
      for (const item of webhookPersists) {
        await persistWebhookChatThreads(client, item.results, item.incident);
      }
    });
  }

  if (prepared.inserted === 0 && prepared.emailQueued === 0 && webhookAttempted === 0 && prepared.ruleCount > 0) {
    log.warn('Notification dispatch: rules matched but no deliveries (recipients empty or actor-only)', {
      entityType: input.entityType,
      entityId: input.entityId,
      triggerKey: input.triggerKey,
      ruleCount: prepared.ruleCount,
    });
  }

  log.info('Dispatched configured notifications', {
    triggerKey: input.triggerKey,
    entityType: input.entityType,
    entityId: input.entityId,
    inserted: prepared.inserted,
    emailQueued: prepared.emailQueued,
    emailSent,
    emailFailed,
    emailSuppressedByIdempotency: prepared.emailSuppressedByIdempotency,
    localeFallbackCount: prepared.localeFallbackCount,
    webhookAttempted,
    webhookSent,
    webhookFailed,
  });
  return prepared.inserted;
}
