/* SPDX-License-Identifier: AGPL-3.0-only */
import type { PoolClient } from 'pg';
import { AppError } from '../middleware/errorHandler';
import { resolveSlaDueAt, startOlaClock } from './sla';
import { copyCallerDefaults, resolveIncidentAssignment } from './incidents/assignment';
import { openCatalogIncidentForRequest } from './incidents/create-catalog-incident';
import { catalogWorkflowForItem } from '../api/catalog/item-fulfillment';
import { applyRequestSlaClock } from '@nova-suite/shared';
import { upsertCustomFields } from './custom-fields';
import {
  enqueueCatalogFulfillmentStartJob,
  enqueueIncidentEscalationStartJob,
  enqueueNotificationDispatchStartJob,
} from '../temporal/workflow-start-queue';
import {
  extractIncidentNumber,
  extractRequestNumber,
  isAutomatedInboundMail,
  isIncidentOpen,
  isRequestClosed,
  isRequestOpen,
  parseReferenceIds,
  ruleMatches,
  stripQuotedReply,
  type InboundEmailAction,
} from './inbound-email-match';

export {
  extractIncidentNumber,
  extractRequestNumber,
  isIncidentOpen,
  isRequestOpen,
  ruleMatches,
  INCIDENT_NUMBER_RE,
  REQUEST_NUMBER_RE,
} from './inbound-email-match';

export const INBOUND_EMAIL_ACTIONS = [
  'create_incident',
  'update_incident',
  'create_request',
  'update_request',
  'ignore',
] as const;
export type { InboundEmailAction };

export type MailboxRow = {
  id: string;
  tenant_id: string;
  name: string;
  address: string;
  credential_slug: string;
  protocol: string;
  config: Record<string, unknown>;
  assignment_group_id: string | null;
  default_service_id: string | null;
  default_service_item_id: string | null;
  poll_interval_seconds: number;
  last_polled_at: string | null;
  last_uid: string | number | null;
  poll_cursor: string | null;
  is_active: boolean;
};

export type InboundEmailRuleRow = {
  id: string;
  mailbox_id: string | null;
  name: string;
  sort_order: number;
  is_active: boolean;
  stop_on_match: boolean;
  match_from_contains: string | null;
  match_from_regex: string | null;
  match_subject_contains: string | null;
  match_subject_regex: string | null;
  match_body_contains: string | null;
  match_has_ticket_ref: boolean;
  match_in_reply_to_known: boolean;
  action: InboundEmailAction;
  service_item_id: string | null;
  require_open_incident: boolean;
  journal_entry_type: 'comment' | 'work_note';
};

export type InboundMessageInput = {
  mailbox_id: string;
  message_id: string | null;
  in_reply_to: string | null;
  references?: string[] | string | null;
  from_address: string;
  to_addresses: string;
  subject: string;
  body_text: string | null;
  body_html: string | null;
  headers?: Record<string, string> | null;
};

type TicketRef = { kind: 'incident' | 'request'; id: string; number: string; status: string };

async function findIncidentByNumber(
  client: PoolClient,
  number: string,
): Promise<TicketRef | null> {
  const r = await client.query(
    `SELECT id, number, status FROM incidents WHERE lower(number) = lower($1) LIMIT 1`,
    [number],
  );
  return r.rows[0] ? { kind: 'incident', ...r.rows[0] } : null;
}

async function findRequestByNumber(
  client: PoolClient,
  number: string,
): Promise<TicketRef | null> {
  const r = await client.query(
    `SELECT id, number, status FROM requests WHERE lower(number) = lower($1) LIMIT 1`,
    [number],
  );
  return r.rows[0] ? { kind: 'request', ...r.rows[0] } : null;
}

async function findTicketByMessageIds(
  client: PoolClient,
  messageIds: string[],
): Promise<TicketRef | null> {
  if (messageIds.length === 0) return null;
  const r = await client.query(
    `SELECT em.incident_id, em.request_id,
            i.number AS incident_number, i.status AS incident_status,
            req.number AS request_number, req.status AS request_status
     FROM email_messages em
     LEFT JOIN incidents i ON i.id = em.incident_id
     LEFT JOIN requests req ON req.id = em.request_id
     WHERE em.message_id = ANY($1::text[])
       AND (em.incident_id IS NOT NULL OR em.request_id IS NOT NULL)
     ORDER BY em.created_at DESC
     LIMIT 1`,
    [messageIds],
  );
  const row = r.rows[0];
  if (!row) return null;
  if (row.request_id) {
    return {
      kind: 'request',
      id: row.request_id,
      number: row.request_number,
      status: row.request_status,
    };
  }
  if (row.incident_id) {
    return {
      kind: 'incident',
      id: row.incident_id,
      number: row.incident_number,
      status: row.incident_status,
    };
  }
  return null;
}

function extractEmailAddress(fromAddress: string): string {
  const open = fromAddress.lastIndexOf('<');
  const close = fromAddress.indexOf('>', open + 1);
  const raw = open >= 0 && close > open
    ? fromAddress.slice(open + 1, close)
    : fromAddress;
  return raw.trim().toLowerCase();
}

async function resolveCallerUserId(client: PoolClient, fromAddress: string): Promise<string | null> {
  const email = extractEmailAddress(fromAddress);
  if (!email || !email.includes('@')) return null;
  const r = await client.query(
    `SELECT id FROM users WHERE lower(email) = $1 AND is_active = true LIMIT 1`,
    [email],
  );
  return r.rows[0]?.id || null;
}

/** Journal author_id is NOT NULL — fall back to an active agent when sender is unknown. */
async function resolveJournalAuthorId(
  client: PoolClient,
  fromAddress: string,
): Promise<string> {
  const callerId = await resolveCallerUserId(client, fromAddress);
  if (callerId) return callerId;
  const r = await client.query(
    `SELECT u.id
     FROM users u
     JOIN user_roles ur ON ur.user_id = u.id
     JOIN roles r ON r.id = ur.role_id
     WHERE u.is_active = true
       AND r.name IN ('admin', 'fulfiller')
     ORDER BY CASE WHEN r.name = 'admin' THEN 0 ELSE 1 END, u.created_at
     LIMIT 1`,
  );
  if (!r.rows[0]?.id) {
    throw new AppError(400, 'No active agent user available to attribute inbound email journal entries');
  }
  return r.rows[0].id as string;
}

async function resolveDefaultAssignmentGroup(
  client: PoolClient,
  mailbox: MailboxRow,
): Promise<string | null> {
  if (mailbox.assignment_group_id) return mailbox.assignment_group_id;
  const r = await client.query(
    `SELECT id FROM assignment_groups
     WHERE is_active = true
     ORDER BY CASE WHEN lower(regexp_replace(name, '[^a-z0-9]', '', 'g')) = 'servicedesk' THEN 0 ELSE 1 END, name
     LIMIT 1`,
  );
  return r.rows[0]?.id || null;
}

export async function listInboundRulesForMailbox(
  client: PoolClient,
  mailboxId: string,
): Promise<InboundEmailRuleRow[]> {
  const r = await client.query(
    `SELECT *
     FROM inbound_email_rules
     WHERE is_active = true
       AND (mailbox_id IS NULL OR mailbox_id = $1)
     ORDER BY sort_order ASC, created_at ASC`,
    [mailboxId],
  );
  return r.rows as InboundEmailRuleRow[];
}

function visibleBody(msg: InboundMessageInput): string {
  const stripped = stripQuotedReply(msg.body_text);
  if (stripped) return stripped;
  return stripQuotedReply(msg.body_html) || msg.body_text || msg.body_html || '';
}

async function appendJournal(
  client: PoolClient,
  incidentId: string,
  entryType: 'comment' | 'work_note',
  content: string,
  authorId: string,
): Promise<void> {
  await client.query(
    `INSERT INTO incident_journal (tenant_id, incident_id, author_id, entry_type, content, is_customer_visible)
     VALUES (current_tenant_id(), $1, $2, $3, $4, $5)`,
    [incidentId, authorId, entryType, content, entryType === 'comment'],
  );
}

async function appendRequestNote(client: PoolClient, requestId: string, content: string): Promise<void> {
  await client.query(
    `UPDATE requests
        SET notes = CASE
              WHEN notes IS NULL OR notes = '' THEN $2
              ELSE notes || E'\\n\\n' || $2
            END,
            updated_at = now()
      WHERE id = $1`,
    [requestId, content],
  );
}

async function createIncidentFromEmail(
  client: PoolClient,
  mailbox: MailboxRow,
  msg: InboundMessageInput,
  tenantId: string,
): Promise<{ id: string; number: string }> {
  const callerId = await resolveCallerUserId(client, msg.from_address);
  const authorId = await resolveJournalAuthorId(client, msg.from_address);
  const impact = 'medium';
  const urgency = 'medium';
  const priorityResult = await client.query(
    'SELECT calculate_priority($1, $2) AS priority',
    [impact, urgency],
  );
  const priority = priorityResult.rows[0]?.priority || 3;
  const defaults = await copyCallerDefaults(client, callerId);
  const routed = await resolveIncidentAssignment(client, {
    serviceId: mailbox.default_service_id,
    companyId: defaults.company_id,
    priority,
    openedVia: 'email',
    fallbackToDesk: false,
  });
  const assignmentGroupId = routed.assignment_group_id
    || await resolveDefaultAssignmentGroup(client, mailbox);
  if (!assignmentGroupId) {
    throw new AppError(400, 'No assignment group configured for mailbox and no Service Desk group found');
  }
  const seqResult = await client.query("SELECT nextval('incident_number_seq')");
  const number = `INC${seqResult.rows[0].nextval.toString().padStart(7, '0')}`;
  const sla = await resolveSlaDueAt(client, 'incident', {
    priority,
    impact,
    urgency,
    category: null,
    serviceId: mailbox.default_service_id,
  });
  const ola = await startOlaClock(client, assignmentGroupId);
  const title = (msg.subject || 'Email incident').slice(0, 500);
  const description = [
    visibleBody(msg),
    '',
    `---`,
    `From: ${msg.from_address}`,
    `To: ${msg.to_addresses}`,
  ].join('\n').slice(0, 10000);

  const inserted = await client.query(
    `INSERT INTO incidents (
       tenant_id, number, title, description,
       status, impact, urgency, priority,
       assigned_to, assignment_group_id, caller_id,
       contact_info, service_id, configuration_item_id,
       category, subcategory, sla_due_at, response_due_at, sla_definition_id,
       ola_group_id, ola_response_due_at, ola_resolution_due_at, ola_responded_at,
       ola_paused_at, ola_paused_ms, opened_via, company_id
     ) VALUES (
       current_tenant_id(), $1, $2, $3,
       'new', $4, $5, $6,
       NULL, $7, $8,
       $9, $10, NULL,
       NULL, NULL, $11, $12, $13,
       $14, $15, $16, $17, $18, $19, 'email', $20
     ) RETURNING id, number`,
    [
      number, title, description || null,
      impact, urgency, priority,
      assignmentGroupId, callerId || authorId,
      msg.from_address || null, mailbox.default_service_id,
      sla.resolutionDueAt, sla.responseDueAt, sla.slaDefinitionId,
      ola.ola_group_id, ola.ola_response_due_at, ola.ola_resolution_due_at, ola.ola_responded_at,
      ola.ola_paused_at, ola.ola_paused_ms, defaults.company_id,
    ],
  );
  const incident = inserted.rows[0] as { id: string; number: string };
  await appendJournal(
    client,
    incident.id,
    'work_note',
    `Incident created from inbound email (${mailbox.address}).`,
    authorId,
  );
  if (sla.resolutionDueAt || sla.responseDueAt) {
    enqueueIncidentEscalationStartJob({
      incidentId: incident.id,
      tenantId,
      priority,
      slaDueAt: sla.resolutionDueAt || sla.responseDueAt!,
      responseDueAt: sla.responseDueAt,
    }).catch(() => {});
  }
  enqueueNotificationDispatchStartJob({
    tenantId,
    entityType: 'incident',
    triggerKey: 'incident.created',
    entityId: incident.id,
    actorUserId: callerId || undefined,
  }).catch(() => {});
  return incident;
}

async function createRequestFromEmail(
  client: PoolClient,
  mailbox: MailboxRow,
  msg: InboundMessageInput,
  tenantId: string,
  serviceItemId: string | null,
): Promise<{ id: string; number: string }> {
  const itemId = serviceItemId || mailbox.default_service_item_id;
  if (!itemId) {
    throw new AppError(400, 'create_request requires a catalog item on the rule or mailbox');
  }
  const callerId = await resolveCallerUserId(client, msg.from_address);
  if (!callerId) {
    throw new AppError(400, 'create_request requires a known requester account for the sender');
  }
  const itemResult = await client.query(
    `SELECT id, name, approval_required, creates_incident, incident_template_id, form_schema
       FROM service_items
      WHERE id = $1 AND is_active = true`,
    [itemId],
  );
  if (!itemResult.rows[0]) {
    throw new AppError(400, 'Catalog item for inbound email is missing or inactive');
  }
  const serviceItem = itemResult.rows[0];
  const workflow = await catalogWorkflowForItem(client, itemId);
  const hasWorkflowTasks = workflow === 'start';
  const seqResult = await client.query("SELECT nextval('request_number_seq')");
  const number = `REQ${seqResult.rows[0].nextval.toString().padStart(7, '0')}`;
  const status = hasWorkflowTasks
    ? 'submitted'
    : (serviceItem.approval_required ? 'pending_approval' : 'in_progress');
  const notes = [
    visibleBody(msg),
    '',
    `---`,
    `Created from inbound email (${mailbox.address})`,
    `From: ${msg.from_address}`,
    `Subject: ${msg.subject}`,
  ].join('\n').slice(0, 10000);

  const inserted = await client.query(
    `INSERT INTO requests (
       tenant_id, number, requester_id, requested_for, service_item_id,
       form_data, delivery_info, status, priority, notes
     ) VALUES (
       current_tenant_id(), $1, $2, $3, $4, $5::jsonb, '{}'::jsonb, $6, 'medium', $7
     ) RETURNING id, number, form_data, notes, priority`,
    [
      number,
      callerId,
      callerId,
      itemId,
      JSON.stringify({
        email_from: extractEmailAddress(msg.from_address),
        email_subject: msg.subject,
      }),
      status,
      notes || null,
    ],
  );
  const request = inserted.rows[0] as {
    id: string;
    number: string;
    form_data: unknown;
    notes: string | null;
    priority: string | null;
  };
  await applyRequestSlaClock(client, request.id);
  await upsertCustomFields(client, 'request', request.id, {}, 'create');

  if (serviceItem.creates_incident && status !== 'pending_approval') {
    await openCatalogIncidentForRequest(client, {
      request: {
        id: request.id,
        number: request.number,
        form_data: request.form_data,
        notes: request.notes,
        priority: request.priority,
      },
      serviceItem,
      callerId,
    });
  }
  if (hasWorkflowTasks) {
    await enqueueCatalogFulfillmentStartJob({
      requestId: request.id,
      tenantId,
      serviceItemId: itemId,
      queryable: client,
    });
  }
  enqueueNotificationDispatchStartJob({
    tenantId,
    entityType: 'request',
    triggerKey: 'request.created',
    entityId: request.id,
    actorUserId: callerId,
  }).catch(() => {});
  return { id: request.id, number: request.number };
}

async function cloneClosedIncidentFromEmail(
  client: PoolClient,
  mailbox: MailboxRow,
  msg: InboundMessageInput,
  tenantId: string,
  original: TicketRef,
): Promise<{ id: string; number: string } | null> {
  const source = await client.query(
    `SELECT caller_id, assignment_group_id, service_id, configuration_item_id, category_id, company_id, title
       FROM incidents WHERE id = $1`,
    [original.id],
  );
  if (!source.rows[0]) return null;
  const created = await createIncidentFromEmail(client, mailbox, {
    ...msg,
    subject: `Re: ${original.number} ${source.rows[0].title || msg.subject || ''}`.slice(0, 500),
  }, tenantId);
  await client.query(
    `UPDATE incidents
        SET parent_incident_id = $2,
            caller_id = COALESCE($3, caller_id),
            assignment_group_id = COALESCE($4, assignment_group_id),
            service_id = COALESCE($5, service_id),
            configuration_item_id = COALESCE($6, configuration_item_id),
            category_id = COALESCE($7, category_id),
            company_id = COALESCE($8, company_id),
            updated_at = now()
      WHERE id = $1`,
    [
      created.id,
      original.id,
      source.rows[0].caller_id,
      source.rows[0].assignment_group_id,
      source.rows[0].service_id,
      source.rows[0].configuration_item_id,
      source.rows[0].category_id,
      source.rows[0].company_id,
    ],
  );
  await appendJournal(
    client,
    original.id,
    'work_note',
    `Closed incident received a reply; cloned as ${created.number}.`,
    await resolveJournalAuthorId(client, msg.from_address),
  );
  return created;
}

async function cloneClosedRequestFromEmail(
  client: PoolClient,
  mailbox: MailboxRow,
  msg: InboundMessageInput,
  tenantId: string,
  original: TicketRef,
): Promise<{ id: string; number: string } | null> {
  const source = await client.query(
    `SELECT service_item_id FROM requests WHERE id = $1`,
    [original.id],
  );
  if (!source.rows[0]?.service_item_id) return null;
  let created: { id: string; number: string };
  try {
    created = await createRequestFromEmail(
      client,
      mailbox,
      { ...msg, subject: `Re: ${original.number} ${msg.subject || ''}`.slice(0, 500) },
      tenantId,
      source.rows[0].service_item_id,
    );
  } catch (err) {
    if (err instanceof AppError && err.message.includes('known requester')) return null;
    throw err;
  }
  await appendRequestNote(
    client,
    original.id,
    `Closed request received a reply; cloned as ${created.number}.`,
  );
  return created;
}

async function markMessage(
  client: PoolClient,
  messageRowId: string,
  patch: {
    processing_status: string;
    processing_notes?: string | null;
    incident_id?: string | null;
    request_id?: string | null;
    matched_rule_id?: string | null;
  },
): Promise<void> {
  await client.query(
    `UPDATE email_messages SET
       processing_status = $2,
       processing_notes = $3,
       incident_id = COALESCE($4, incident_id),
       request_id = COALESCE($5, request_id),
       matched_rule_id = COALESCE($6, matched_rule_id),
       processed_at = now()
     WHERE id = $1`,
    [
      messageRowId,
      patch.processing_status,
      patch.processing_notes ?? null,
      patch.incident_id ?? null,
      patch.request_id ?? null,
      patch.matched_rule_id ?? null,
    ],
  );
}

export type ProcessResult = {
  email_message_id: string;
  status: string;
  incident_id: string | null;
  incident_number: string | null;
  request_id: string | null;
  request_number: string | null;
  notes: string;
};

/**
 * Persist an inbound message (if needed) and apply ordered inbound rules.
 * Updates only apply when the ticket is still open.
 */
export async function ingestAndProcessInboundEmail(
  client: PoolClient,
  tenantId: string,
  mailbox: MailboxRow,
  msg: InboundMessageInput,
): Promise<ProcessResult> {
  if (msg.message_id) {
    const existing = await client.query(
      `SELECT id, processing_status, incident_id, request_id, processing_notes
       FROM email_messages
       WHERE message_id = $1
         AND mailbox_id IS NOT DISTINCT FROM $2
       LIMIT 1`,
      [msg.message_id, msg.mailbox_id],
    );
    if (existing.rows[0]) {
      return {
        email_message_id: existing.rows[0].id,
        status: existing.rows[0].processing_status,
        incident_id: existing.rows[0].incident_id,
        incident_number: null,
        request_id: existing.rows[0].request_id,
        request_number: null,
        notes: existing.rows[0].processing_notes || 'Duplicate message-id; skipped',
      };
    }
  }

  const references = parseReferenceIds(msg.in_reply_to, msg.references);
  const inserted = await client.query(
    `INSERT INTO email_messages (
       tenant_id, mailbox_id, direction, message_id, in_reply_to, references_header,
       from_address, to_addresses, subject, body_text, body_html, processing_status
     ) VALUES (
       current_tenant_id(), $1, 'inbound', $2, $3, $4,
       $5, $6, $7, $8, $9, 'received'
     ) RETURNING id`,
    [
      msg.mailbox_id,
      msg.message_id,
      msg.in_reply_to,
      references.length ? references.join(' ') : null,
      msg.from_address,
      msg.to_addresses,
      msg.subject,
      msg.body_text,
      msg.body_html,
    ],
  );
  const emailMessageId = inserted.rows[0].id as string;

  try {
    if (isAutomatedInboundMail({
      from_address: msg.from_address,
      subject: msg.subject,
      headers: msg.headers,
    })) {
      const notes = 'Ignored automated or bounce message';
      await markMessage(client, emailMessageId, {
        processing_status: 'ignored',
        processing_notes: notes,
      });
      return {
        email_message_id: emailMessageId,
        status: 'ignored',
        incident_id: null,
        incident_number: null,
        request_id: null,
        request_number: null,
        notes,
      };
    }

    const haystack = `${msg.subject}\n${msg.body_text || ''}\n${msg.body_html || ''}`;
    const requestRef = extractRequestNumber(msg.subject) || extractRequestNumber(haystack);
    const incidentRef = extractIncidentNumber(msg.subject) || extractIncidentNumber(haystack);
    const replyTicket = await findTicketByMessageIds(client, references);
    const numberedRequest = requestRef ? await findRequestByNumber(client, requestRef) : null;
    const numberedIncident = incidentRef ? await findIncidentByNumber(client, incidentRef) : null;
    const linkedRequest = (replyTicket?.kind === 'request' ? replyTicket : null) || numberedRequest;
    const linkedIncident = (replyTicket?.kind === 'incident' ? replyTicket : null) || numberedIncident;
    const linkedTicket = linkedRequest || linkedIncident;

    const rules = await listInboundRulesForMailbox(client, mailbox.id);
    const matchCtx = {
      hasTicketRef: Boolean(requestRef || incidentRef || replyTicket),
      inReplyKnown: Boolean(replyTicket),
    };

    let lastStatus = 'ignored';
    let lastNotes = 'No matching inbound rule; default handling applied';
    let lastIncidentId: string | null = null;
    let lastIncidentNumber: string | null = null;
    let lastRequestId: string | null = null;
    let lastRequestNumber: string | null = null;
    let matchedAny = false;
    let stopped = false;

    const runIncidentUpdate = async (
      incident: TicketRef,
      rule: InboundEmailRuleRow | null,
    ): Promise<'updated' | 'skipped_closed'> => {
      if (rule?.require_open_incident !== false && !isIncidentOpen(incident.status)) {
        if (incident.status === 'closed' || incident.status === 'cancelled') {
          const cloned = await cloneClosedIncidentFromEmail(client, mailbox, msg, tenantId, incident);
          return cloned ? 'updated' : 'skipped_closed';
        }
        return 'skipped_closed';
      }
      const authorId = await resolveJournalAuthorId(client, msg.from_address);
      const content = [
        `Inbound email from ${msg.from_address}`,
        `Subject: ${msg.subject}`,
        '',
        visibleBody(msg) || '(no body)',
      ].join('\n').slice(0, 10000);
      await appendJournal(
        client,
        incident.id,
        rule?.journal_entry_type || 'comment',
        content,
        authorId,
      );
      return 'updated';
    };

    const runRequestUpdate = async (
      request: TicketRef,
      rule: InboundEmailRuleRow | null,
    ): Promise<'updated' | 'skipped_closed'> => {
      if (rule?.require_open_incident !== false && !isRequestOpen(request.status)) {
        if (isRequestClosed(request.status)) {
          const cloned = await cloneClosedRequestFromEmail(client, mailbox, msg, tenantId, request);
          return cloned ? 'updated' : 'skipped_closed';
        }
        return 'skipped_closed';
      }
      const content = [
        `Inbound email from ${msg.from_address}`,
        `Subject: ${msg.subject}`,
        '',
        visibleBody(msg) || '(no body)',
      ].join('\n').slice(0, 10000);
      await appendRequestNote(client, request.id, content);
      return 'updated';
    };

    const applyLinkedUpdate = async (
      ticket: TicketRef,
      rule: InboundEmailRuleRow | null,
    ): Promise<void> => {
      const outcome = ticket.kind === 'request'
        ? await runRequestUpdate(ticket, rule)
        : await runIncidentUpdate(ticket, rule);
      lastStatus = outcome;
      if (ticket.kind === 'request') {
        lastRequestId = ticket.id;
        lastRequestNumber = ticket.number;
      } else {
        lastIncidentId = ticket.id;
        lastIncidentNumber = ticket.number;
      }
      const prefix = rule ? `Matched rule "${rule.name}"` : 'Default handling';
      lastNotes = outcome === 'skipped_closed'
        ? `${prefix}: ${ticket.kind} ${ticket.number} is not open`
        : `${prefix}: ${isRequestClosed(ticket.status) || ticket.status === 'closed' || ticket.status === 'cancelled' ? 'cloned from' : 'updated'} ${ticket.number}`;
      await markMessage(client, emailMessageId, {
        processing_status: lastStatus,
        processing_notes: lastNotes,
        incident_id: ticket.kind === 'incident' ? ticket.id : null,
        request_id: ticket.kind === 'request' ? ticket.id : null,
        matched_rule_id: rule?.id ?? null,
      });
    };

    for (const rule of rules) {
      if (!ruleMatches(rule, msg, matchCtx)) continue;
      matchedAny = true;
      if (rule.action === 'ignore') {
        lastStatus = 'ignored';
        lastNotes = `Matched rule "${rule.name}" → ignore`;
        await markMessage(client, emailMessageId, {
          processing_status: lastStatus,
          processing_notes: lastNotes,
          matched_rule_id: rule.id,
        });
      } else if (rule.action === 'create_incident' || rule.action === 'create_request') {
        if (linkedTicket) {
          await applyLinkedUpdate(linkedTicket, rule);
        } else if (rule.action === 'create_incident') {
          const created = await createIncidentFromEmail(client, mailbox, msg, tenantId);
          lastStatus = 'created';
          lastNotes = `Matched rule "${rule.name}" → created ${created.number}`;
          lastIncidentId = created.id;
          lastIncidentNumber = created.number;
          await markMessage(client, emailMessageId, {
            processing_status: lastStatus,
            processing_notes: lastNotes,
            incident_id: created.id,
            matched_rule_id: rule.id,
          });
        } else {
          try {
            const created = await createRequestFromEmail(
              client,
              mailbox,
              msg,
              tenantId,
              rule.service_item_id,
            );
            lastStatus = 'created';
            lastNotes = `Matched rule "${rule.name}" → created ${created.number}`;
            lastRequestId = created.id;
            lastRequestNumber = created.number;
            await markMessage(client, emailMessageId, {
              processing_status: lastStatus,
              processing_notes: lastNotes,
              request_id: created.id,
              matched_rule_id: rule.id,
            });
          } catch (err) {
            if (err instanceof AppError && err.message.includes('known requester')) {
              const created = await createIncidentFromEmail(client, mailbox, msg, tenantId);
              lastStatus = 'created';
              lastNotes = `Matched rule "${rule.name}" → sender is unknown; created ${created.number} instead of a request`;
              lastIncidentId = created.id;
              lastIncidentNumber = created.number;
              await markMessage(client, emailMessageId, {
                processing_status: lastStatus,
                processing_notes: lastNotes,
                incident_id: created.id,
                matched_rule_id: rule.id,
              });
            } else {
              throw err;
            }
          }
        }
      } else if (rule.action === 'update_incident') {
        if (!linkedIncident) {
          lastStatus = 'ignored';
          lastNotes = `Matched rule "${rule.name}" → update, but no incident reference found`;
          await markMessage(client, emailMessageId, {
            processing_status: lastStatus,
            processing_notes: lastNotes,
            matched_rule_id: rule.id,
          });
        } else {
          await applyLinkedUpdate(linkedIncident, rule);
        }
      } else if (rule.action === 'update_request') {
        if (!linkedRequest) {
          lastStatus = 'ignored';
          lastNotes = `Matched rule "${rule.name}" → update, but no request reference found`;
          await markMessage(client, emailMessageId, {
            processing_status: lastStatus,
            processing_notes: lastNotes,
            matched_rule_id: rule.id,
          });
        } else {
          await applyLinkedUpdate(linkedRequest, rule);
        }
      }

      if (rule.stop_on_match) {
        stopped = true;
        break;
      }
    }

    if (!matchedAny || (!stopped && lastStatus === 'ignored' && !lastIncidentId && !lastRequestId)) {
      if (linkedTicket) {
        await applyLinkedUpdate(linkedTicket, null);
      } else if (mailbox.default_service_item_id) {
        try {
          const created = await createRequestFromEmail(
            client,
            mailbox,
            msg,
            tenantId,
            mailbox.default_service_item_id,
          );
          lastStatus = 'created';
          lastRequestId = created.id;
          lastRequestNumber = created.number;
          lastNotes = `Default handling: created ${created.number}`;
        } catch (err) {
          if (err instanceof AppError && err.message.includes('known requester')) {
            const created = await createIncidentFromEmail(client, mailbox, msg, tenantId);
            lastStatus = 'created';
            lastIncidentId = created.id;
            lastIncidentNumber = created.number;
            lastNotes = `Default handling: sender is unknown; created ${created.number} instead of a request`;
          } else {
            throw err;
          }
        }
        await markMessage(client, emailMessageId, {
          processing_status: lastStatus,
          processing_notes: lastNotes,
          incident_id: lastIncidentId,
          request_id: lastRequestId,
        });
      } else {
        const created = await createIncidentFromEmail(client, mailbox, msg, tenantId);
        lastStatus = 'created';
        lastIncidentId = created.id;
        lastIncidentNumber = created.number;
        lastNotes = `Default handling: created ${created.number}`;
        await markMessage(client, emailMessageId, {
          processing_status: lastStatus,
          processing_notes: lastNotes,
          incident_id: lastIncidentId,
        });
      }
    }

    return {
      email_message_id: emailMessageId,
      status: lastStatus,
      incident_id: lastIncidentId,
      incident_number: lastIncidentNumber,
      request_id: lastRequestId,
      request_number: lastRequestNumber,
      notes: lastNotes,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Processing failed';
    await markMessage(client, emailMessageId, {
      processing_status: 'error',
      processing_notes: message,
    });
    throw err;
  }
}

export async function getMailbox(
  client: PoolClient,
  mailboxId: string,
): Promise<MailboxRow | null> {
  const r = await client.query(`SELECT * FROM mailboxes WHERE id = $1`, [mailboxId]);
  return (r.rows[0] as MailboxRow) || null;
}
