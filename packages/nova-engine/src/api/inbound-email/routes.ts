/* SPDX-License-Identifier: AGPL-3.0-only */
import { Router, Request, Response, NextFunction } from 'express';
import { loadCredentialSecretsBySlugs } from '@nova-suite/shared/node';
import { authenticate, requireRole, setTenantRLS, releaseTenantClient, getRequestClient } from '../../middleware/auth';
import { AppError } from '../../middleware/errorHandler';
import {
  INBOUND_EMAIL_ACTIONS,
  type InboundEmailAction,
  getMailbox,
  ingestAndProcessInboundEmail,
} from '../../domain/inbound-email';
import {
  parseMailboxConfig,
  probeImapLogin,
  resolveImapAuth,
} from '../../domain/inbound-email-imap';
import {
  fetchMailboxAccessToken,
  parseMailboxOAuthCredential,
  probeGraphMailbox,
} from '@nova-suite/shared/node';
import { db } from '../../data/db';
import { config } from '../../config';
import { requireAutomationSharedKey } from '../../middleware/automation-key';
import { reconcileInboundEmailPollSchedule } from '../../temporal/workflow-start-queue';
import { logger } from '../../logger';

function scheduleInboundEmailPollReconcile(): void {
  void reconcileInboundEmailPollSchedule().catch((err) => {
    logger.warn({ err }, 'Inbound email poll schedule reconcile failed after mailbox change');
  });
}

const EMAIL_MESSAGE_COLUMNS = `
  em.id, em.mailbox_id, em.message_id, em.from_address, em.to_addresses, em.subject,
  em.processing_status, em.processing_notes, em.incident_id, em.request_id, em.matched_rule_id,
  em.processed_at, em.created_at,
  mb.name AS mailbox_name,
  r.name AS matched_rule_name,
  r.action AS matched_rule_action,
  i.number AS incident_number,
  req.number AS request_number
`;

const MAILBOX_COLUMNS = `
  id, name, address, credential_slug, protocol, config,
  assignment_group_id, default_service_id, default_service_item_id, poll_interval_seconds,
  last_polled_at, last_uid, poll_cursor, is_active, created_at, updated_at
`;

const RULE_COLUMNS = `
  id, mailbox_id, name, sort_order, is_active, stop_on_match,
  match_from_contains, match_from_regex, match_subject_contains, match_subject_regex,
  match_body_contains, match_has_ticket_ref, match_in_reply_to_known,
  action, service_item_id, require_open_incident, journal_entry_type, created_at, updated_at
`;

function blankToNull(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
}

function parsePollInterval(raw: unknown, fallback = 60): number {
  const n = typeof raw === 'number' ? raw : Number.parseInt(String(raw ?? ''), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(86400, Math.max(30, Math.trunc(n)));
}

function parseSortOrder(raw: unknown, fallback = 100): number {
  const n = typeof raw === 'number' ? raw : Number.parseInt(String(raw ?? ''), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.trunc(n);
}

function parseAction(raw: unknown): InboundEmailAction {
  const action = String(raw || '').trim() as InboundEmailAction;
  if (!(INBOUND_EMAIL_ACTIONS as readonly string[]).includes(action)) {
    throw new AppError(400, `action must be one of: ${INBOUND_EMAIL_ACTIONS.join(', ')}`);
  }
  return action;
}

function parseJournalEntryType(raw: unknown): 'comment' | 'work_note' {
  const v = String(raw || 'comment').trim();
  if (v !== 'comment' && v !== 'work_note') {
    throw new AppError(400, 'journal_entry_type must be comment or work_note');
  }
  return v;
}

function parseProtocol(raw: unknown, fallback: 'imap' | 'graph' = 'imap'): 'imap' | 'graph' {
  const protocol = String(raw || fallback).trim().toLowerCase();
  if (protocol === 'imap' || protocol === 'graph') return protocol;
  throw new AppError(400, 'protocol must be imap or graph');
}

function parseConfig(raw: unknown): Record<string, unknown> {
  if (raw === undefined || raw === null) return {};
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      throw new AppError(400, 'config must be a JSON object');
    }
    throw new AppError(400, 'config must be a JSON object');
  }
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  throw new AppError(400, 'config must be a JSON object');
}

// ─── Admin CRUD (mounted under /api/admin/mailboxes and /api/admin/inbound-email-rules) ───

const mailboxesRouter = Router();
mailboxesRouter.use(authenticate, requireRole('admin'), setTenantRLS, releaseTenantClient);

mailboxesRouter.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const r = await client.query(
      `SELECT ${MAILBOX_COLUMNS} FROM mailboxes ORDER BY name ASC`,
    );
    res.json({ mailboxes: r.rows });
  } catch (err) {
    next(err);
  }
});

mailboxesRouter.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const name = String(req.body?.name || '').trim();
    const address = String(req.body?.address || '').trim().toLowerCase();
    const credentialSlug = String(req.body?.credential_slug || '').trim();
    if (!name) throw new AppError(400, 'name is required');
    if (!address || !address.includes('@')) throw new AppError(400, 'address must be a valid email');
    if (!credentialSlug) throw new AppError(400, 'credential_slug is required');
    const configJson = parseConfig(req.body?.config);
    const protocol = parseProtocol(req.body?.protocol);
    if (protocol === 'imap') {
      const host = String(configJson.host || configJson.imap_host || '').trim();
      if (!host) throw new AppError(400, 'IMAP mailbox config.host is required');
    }
    const row = await client.query(
      `INSERT INTO mailboxes (
         tenant_id, name, address, credential_slug, protocol, config,
         assignment_group_id, default_service_id, default_service_item_id,
         poll_interval_seconds, is_active
       ) VALUES (
         current_tenant_id(), $1, $2, $3, $4, $5::jsonb,
         $6, $7, $8, $9, $10
       ) RETURNING ${MAILBOX_COLUMNS}`,
      [
        name,
        address,
        credentialSlug,
        protocol,
        JSON.stringify(configJson),
        blankToNull(req.body?.assignment_group_id),
        blankToNull(req.body?.default_service_id),
        blankToNull(req.body?.default_service_item_id),
        parsePollInterval(req.body?.poll_interval_seconds),
        req.body?.is_active !== false,
      ],
    );
    scheduleInboundEmailPollReconcile();
    res.status(201).json(row.rows[0]);
  } catch (err) {
    next(err);
  }
});

mailboxesRouter.patch('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const id = String(req.params.id);
    const existing = await getMailbox(client, id);
    if (!existing) throw new AppError(404, 'Mailbox not found');
    const sets: string[] = [];
    const vals: unknown[] = [];
    let i = 1;

    if (req.body?.name !== undefined) {
      const name = String(req.body.name || '').trim();
      if (!name) throw new AppError(400, 'name is required');
      sets.push(`name = $${i++}`);
      vals.push(name);
    }
    if (req.body?.address !== undefined) {
      const address = String(req.body.address || '').trim().toLowerCase();
      if (!address || !address.includes('@')) throw new AppError(400, 'address must be a valid email');
      sets.push(`address = $${i++}`);
      vals.push(address);
    }
    if (req.body?.credential_slug !== undefined) {
      const slug = String(req.body.credential_slug || '').trim();
      if (!slug) throw new AppError(400, 'credential_slug is required');
      sets.push(`credential_slug = $${i++}`);
      vals.push(slug);
    }
    if (req.body?.protocol !== undefined) {
      const protocol = parseProtocol(req.body.protocol);
      sets.push(`protocol = $${i++}`);
      vals.push(protocol);
      if (protocol !== existing.protocol) {
        sets.push('last_uid = NULL');
        sets.push('poll_cursor = NULL');
      }
    }
    if (req.body?.config !== undefined) {
      sets.push(`config = $${i++}::jsonb`);
      vals.push(JSON.stringify(parseConfig(req.body.config)));
    }
    if (req.body?.assignment_group_id !== undefined) {
      sets.push(`assignment_group_id = $${i++}`);
      vals.push(blankToNull(req.body.assignment_group_id));
    }
    if (req.body?.default_service_id !== undefined) {
      sets.push(`default_service_id = $${i++}`);
      vals.push(blankToNull(req.body.default_service_id));
    }
    if (req.body?.default_service_item_id !== undefined) {
      sets.push(`default_service_item_id = $${i++}`);
      vals.push(blankToNull(req.body.default_service_item_id));
    }
    if (req.body?.poll_interval_seconds !== undefined) {
      sets.push(`poll_interval_seconds = $${i++}`);
      vals.push(parsePollInterval(req.body.poll_interval_seconds));
    }
    if (req.body?.is_active !== undefined) {
      sets.push(`is_active = $${i++}`);
      vals.push(Boolean(req.body.is_active));
    }
    if (sets.length === 0) {
      res.json({ success: true });
      return;
    }
    vals.push(id);
    const result = await client.query(
      `UPDATE mailboxes SET ${sets.join(', ')}
       WHERE id = $${i} AND tenant_id = current_tenant_id()
       RETURNING id`,
      vals,
    );
    if (result.rowCount === 0) throw new AppError(404, 'Mailbox not found');
    scheduleInboundEmailPollReconcile();
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

mailboxesRouter.delete('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const id = String(req.params.id);
    const result = await client.query(
      `DELETE FROM mailboxes WHERE id = $1 AND tenant_id = current_tenant_id() RETURNING id`,
      [id],
    );
    if (result.rowCount === 0) throw new AppError(404, 'Mailbox not found');
    scheduleInboundEmailPollReconcile();
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

mailboxesRouter.get('/messages', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const mailboxId = blankToNull(req.query.mailbox_id);
    const limit = Math.min(200, Math.max(1, Number.parseInt(String(req.query.limit || '50'), 10) || 50));
    if (mailboxId) {
      const mailbox = await getMailbox(client, mailboxId);
      if (!mailbox) throw new AppError(404, 'Mailbox not found');
    }
    const r = await client.query(
      `SELECT ${EMAIL_MESSAGE_COLUMNS}
       FROM email_messages em
       JOIN mailboxes mb ON mb.id = em.mailbox_id
       LEFT JOIN inbound_email_rules r ON r.id = em.matched_rule_id
       LEFT JOIN incidents i ON i.id = em.incident_id
       LEFT JOIN requests req ON req.id = em.request_id
       WHERE ($1::uuid IS NULL OR em.mailbox_id = $1)
       ORDER BY em.created_at DESC
       LIMIT $2`,
      [mailboxId, limit],
    );
    res.json({ messages: r.rows });
  } catch (err) {
    next(err);
  }
});

mailboxesRouter.get('/:id/messages', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const id = String(req.params.id);
    const limit = Math.min(100, Math.max(1, Number.parseInt(String(req.query.limit || '50'), 10) || 50));
    const mailbox = await getMailbox(client, id);
    if (!mailbox) throw new AppError(404, 'Mailbox not found');
    const r = await client.query(
      `SELECT ${EMAIL_MESSAGE_COLUMNS}
       FROM email_messages em
       JOIN mailboxes mb ON mb.id = em.mailbox_id
       LEFT JOIN inbound_email_rules r ON r.id = em.matched_rule_id
       LEFT JOIN incidents i ON i.id = em.incident_id
       LEFT JOIN requests req ON req.id = em.request_id
       WHERE em.mailbox_id = $1
       ORDER BY em.created_at DESC
       LIMIT $2`,
      [id, limit],
    );
    res.json({ messages: r.rows });
  } catch (err) {
    next(err);
  }
});

mailboxesRouter.post('/:id/test-login', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const id = String(req.params.id);
    const mailbox = await getMailbox(client, id);
    if (!mailbox) throw new AppError(404, 'Mailbox not found');
    if (!config.credentials.masterKey || config.credentials.masterKey.length < 16) {
      throw new AppError(503, 'CREDENTIALS_MASTER_KEY is not set or too short on the API server');
    }
    const cfg = parseMailboxConfig(mailbox.config);
    const folder = String(cfg.mailbox || cfg.folder || 'INBOX');
    const secrets = await loadCredentialSecretsBySlugs(
      client,
      config.credentials.masterKey,
      req.user!.tenant_id,
      [mailbox.credential_slug],
    );
    const secret = secrets[mailbox.credential_slug];
    if (!secret) throw new AppError(400, `Credential slug "${mailbox.credential_slug}" not found`);
    if (mailbox.protocol === 'graph') {
      const parsed = parseMailboxOAuthCredential(secret, cfg, mailbox.address, 'graph');
      const token = await fetchMailboxAccessToken(parsed);
      const probe = await probeGraphMailbox({
        accessToken: token.accessToken,
        address: mailbox.address,
        folder,
      });
      res.json(probe);
      return;
    }
    const host = String(cfg.host || cfg.imap_host || '').trim();
    if (!host) throw new AppError(400, 'Mailbox config.host is required');
    const port = Number(cfg.port || cfg.imap_port || 993);
    const secure = cfg.secure !== false && cfg.tls !== false;
    const auth = await resolveImapAuth(secret, cfg, mailbox.address);
    const probe = await probeImapLogin({
      host,
      port: Number.isFinite(port) ? port : 993,
      secure,
      folder,
      auth,
    });
    res.json(probe);
  } catch (err) {
    next(err);
  }
});

mailboxesRouter.post('/:id/ingest', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const id = String(req.params.id);
    const mailbox = await getMailbox(client, id);
    if (!mailbox) throw new AppError(404, 'Mailbox not found');
    const fromAddress = String(req.body?.from_address || '').trim();
    const subject = String(req.body?.subject || '').trim();
    if (!fromAddress) throw new AppError(400, 'from_address is required');
    const result = await ingestAndProcessInboundEmail(client, req.user!.tenant_id, mailbox, {
      mailbox_id: mailbox.id,
      message_id: blankToNull(req.body?.message_id),
      in_reply_to: blankToNull(req.body?.in_reply_to),
      references: Array.isArray(req.body?.references) ? req.body.references : blankToNull(req.body?.references),
      from_address: fromAddress,
      to_addresses: String(req.body?.to_addresses || mailbox.address),
      subject: subject || '(no subject)',
      body_text: blankToNull(req.body?.body_text),
      body_html: blankToNull(req.body?.body_html),
      headers: req.body?.headers && typeof req.body.headers === 'object' ? req.body.headers : null,
    });
    res.status(202).json(result);
  } catch (err) {
    next(err);
  }
});

const rulesRouter = Router();
rulesRouter.use(authenticate, requireRole('admin'), setTenantRLS, releaseTenantClient);

rulesRouter.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const mailboxId = blankToNull(req.query.mailbox_id);
    const r = mailboxId
      ? await client.query(
          `SELECT ${RULE_COLUMNS}
           FROM inbound_email_rules
           WHERE mailbox_id IS NULL OR mailbox_id = $1
           ORDER BY sort_order ASC, created_at ASC`,
          [mailboxId],
        )
      : await client.query(
          `SELECT ${RULE_COLUMNS}
           FROM inbound_email_rules
           ORDER BY sort_order ASC, created_at ASC`,
        );
    res.json({ inbound_email_rules: r.rows });
  } catch (err) {
    next(err);
  }
});

rulesRouter.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const name = String(req.body?.name || '').trim();
    if (!name) throw new AppError(400, 'name is required');
    const action = parseAction(req.body?.action);
    const mailboxId = blankToNull(req.body?.mailbox_id);
    if (mailboxId) {
      const mb = await getMailbox(client, mailboxId);
      if (!mb) throw new AppError(400, 'mailbox_id not found');
    }
    const row = await client.query(
      `INSERT INTO inbound_email_rules (
         tenant_id, mailbox_id, name, sort_order, is_active, stop_on_match,
         match_from_contains, match_from_regex, match_subject_contains, match_subject_regex,
         match_body_contains, match_has_ticket_ref, match_in_reply_to_known,
         action, service_item_id, require_open_incident, journal_entry_type
       ) VALUES (
         current_tenant_id(), $1, $2, $3, $4, $5,
         $6, $7, $8, $9,
         $10, $11, $12,
         $13, $14, $15, $16
       ) RETURNING ${RULE_COLUMNS}`,
      [
        mailboxId,
        name,
        parseSortOrder(req.body?.sort_order, 100),
        req.body?.is_active !== false,
        req.body?.stop_on_match !== false,
        blankToNull(req.body?.match_from_contains),
        blankToNull(req.body?.match_from_regex),
        blankToNull(req.body?.match_subject_contains),
        blankToNull(req.body?.match_subject_regex),
        blankToNull(req.body?.match_body_contains),
        Boolean(req.body?.match_has_ticket_ref),
        Boolean(req.body?.match_in_reply_to_known),
        action,
        blankToNull(req.body?.service_item_id),
        req.body?.require_open_incident !== false,
        parseJournalEntryType(req.body?.journal_entry_type),
      ],
    );
    res.status(201).json(row.rows[0]);
  } catch (err) {
    next(err);
  }
});

rulesRouter.patch('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const id = String(req.params.id);
    const sets: string[] = [];
    const vals: unknown[] = [];
    let i = 1;

    if (req.body?.name !== undefined) {
      const name = String(req.body.name || '').trim();
      if (!name) throw new AppError(400, 'name is required');
      sets.push(`name = $${i++}`);
      vals.push(name);
    }
    if (req.body?.mailbox_id !== undefined) {
      const mailboxId = blankToNull(req.body.mailbox_id);
      if (mailboxId) {
        const mb = await getMailbox(client, mailboxId);
        if (!mb) throw new AppError(400, 'mailbox_id not found');
      }
      sets.push(`mailbox_id = $${i++}`);
      vals.push(mailboxId);
    }
    if (req.body?.sort_order !== undefined) {
      sets.push(`sort_order = $${i++}`);
      vals.push(parseSortOrder(req.body.sort_order));
    }
    if (req.body?.is_active !== undefined) {
      sets.push(`is_active = $${i++}`);
      vals.push(Boolean(req.body.is_active));
    }
    if (req.body?.stop_on_match !== undefined) {
      sets.push(`stop_on_match = $${i++}`);
      vals.push(Boolean(req.body.stop_on_match));
    }
    for (const key of [
      'match_from_contains',
      'match_from_regex',
      'match_subject_contains',
      'match_subject_regex',
      'match_body_contains',
    ] as const) {
      if (req.body?.[key] !== undefined) {
        sets.push(`${key} = $${i++}`);
        vals.push(blankToNull(req.body[key]));
      }
    }
    if (req.body?.match_has_ticket_ref !== undefined) {
      sets.push(`match_has_ticket_ref = $${i++}`);
      vals.push(Boolean(req.body.match_has_ticket_ref));
    }
    if (req.body?.match_in_reply_to_known !== undefined) {
      sets.push(`match_in_reply_to_known = $${i++}`);
      vals.push(Boolean(req.body.match_in_reply_to_known));
    }
    if (req.body?.action !== undefined) {
      sets.push(`action = $${i++}`);
      vals.push(parseAction(req.body.action));
    }
    if (req.body?.service_item_id !== undefined) {
      sets.push(`service_item_id = $${i++}`);
      vals.push(blankToNull(req.body.service_item_id));
    }
    if (req.body?.require_open_incident !== undefined) {
      sets.push(`require_open_incident = $${i++}`);
      vals.push(Boolean(req.body.require_open_incident));
    }
    if (req.body?.journal_entry_type !== undefined) {
      sets.push(`journal_entry_type = $${i++}`);
      vals.push(parseJournalEntryType(req.body.journal_entry_type));
    }
    if (sets.length === 0) {
      res.json({ success: true });
      return;
    }
    vals.push(id);
    const result = await client.query(
      `UPDATE inbound_email_rules SET ${sets.join(', ')}
       WHERE id = $${i} AND tenant_id = current_tenant_id()
       RETURNING id`,
      vals,
    );
    if (result.rowCount === 0) throw new AppError(404, 'Inbound email rule not found');
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

rulesRouter.delete('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const id = String(req.params.id);
    const result = await client.query(
      `DELETE FROM inbound_email_rules WHERE id = $1 AND tenant_id = current_tenant_id() RETURNING id`,
      [id],
    );
    if (result.rowCount === 0) throw new AppError(404, 'Inbound email rule not found');
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

// ─── Internal (worker → engine) ───

const internalRouter = Router();

internalRouter.post('/inbound-email', requireAutomationSharedKey, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const tenantId = String(req.body?.tenant_id || '').trim();
    const mailboxId = String(req.body?.mailbox_id || '').trim();
    if (!tenantId) throw new AppError(400, 'tenant_id is required');
    if (!mailboxId) throw new AppError(400, 'mailbox_id is required');
    const msg = req.body?.message;
    if (!msg || typeof msg !== 'object') throw new AppError(400, 'message is required');
    const fromAddress = String(msg.from_address || '').trim();
    if (!fromAddress) throw new AppError(400, 'message.from_address is required');

    const result = await db.withTenantTransaction(
      tenantId,
      '00000000-0000-0000-0000-000000000000',
      'system',
      async (client) => {
        const mailbox = await getMailbox(client, mailboxId);
        if (!mailbox) throw new AppError(404, 'Mailbox not found');
        return ingestAndProcessInboundEmail(client, tenantId, mailbox, {
          mailbox_id: mailbox.id,
          message_id: blankToNull(msg.message_id),
          in_reply_to: blankToNull(msg.in_reply_to),
          references: Array.isArray(msg.references) ? msg.references : blankToNull(msg.references),
          from_address: fromAddress,
          to_addresses: String(msg.to_addresses || mailbox.address),
          subject: String(msg.subject || '(no subject)'),
          body_text: blankToNull(msg.body_text),
          body_html: blankToNull(msg.body_html),
          headers: msg.headers && typeof msg.headers === 'object' ? msg.headers : null,
        });
      },
    );
    res.status(202).json(result);
  } catch (err) {
    next(err);
  }
});

export {
  mailboxesRouter as inboundEmailMailboxesRoutes,
  rulesRouter as inboundEmailRulesRoutes,
  internalRouter as inboundEmailInternalRoutes,
};
