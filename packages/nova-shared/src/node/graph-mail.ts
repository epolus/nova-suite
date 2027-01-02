/* SPDX-License-Identifier: AGPL-3.0-only */
import { fetchPublicHttp } from './public-http-url';

export type GraphMailboxProbe = {
  ok: boolean;
  message: string;
  folder?: string;
  message_count?: number;
};

export type GraphInboundMessage = {
  id: string;
  receivedDateTime: string;
  message_id: string | null;
  in_reply_to: string | null;
  references: string[];
  from_address: string;
  to_addresses: string;
  subject: string;
  body_text: string | null;
  body_html: string | null;
  headers: Record<string, string>;
};

type GraphEmailAddress = { emailAddress?: { address?: string; name?: string } };
type GraphHeader = { name?: string; value?: string };
type GraphMessage = {
  id?: string;
  internetMessageId?: string;
  receivedDateTime?: string;
  subject?: string;
  from?: GraphEmailAddress;
  toRecipients?: GraphEmailAddress[];
  body?: { contentType?: string; content?: string };
  internetMessageHeaders?: GraphHeader[];
};

const GRAPH_ORIGIN = 'https://graph.microsoft.com';

function graphFolderId(folder: string): string {
  const raw = folder.trim() || 'INBOX';
  if (raw.toUpperCase() === 'INBOX') return 'inbox';
  return raw;
}

function headerMap(headers: GraphHeader[] | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const header of headers || []) {
    const name = String(header.name || '').trim().toLowerCase();
    if (!name) continue;
    out[name] = String(header.value || '');
  }
  return out;
}

function formatAddress(value: GraphEmailAddress | undefined): string {
  const address = value?.emailAddress?.address?.trim() || '';
  const name = value?.emailAddress?.name?.trim() || '';
  if (name && address) return `${name} <${address}>`;
  return address || name;
}

function splitReferences(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw.split(/\s+/).map((part) => part.trim()).filter(Boolean);
}

function mapGraphMessage(msg: GraphMessage, mailboxAddress: string): GraphInboundMessage | null {
  const id = String(msg.id || '').trim();
  const receivedDateTime = String(msg.receivedDateTime || '').trim();
  if (!id || !receivedDateTime) return null;
  const headers = headerMap(msg.internetMessageHeaders);
  const to = (msg.toRecipients || []).map(formatAddress).filter(Boolean).join(', ') || mailboxAddress;
  const contentType = String(msg.body?.contentType || '').toLowerCase();
  const content = typeof msg.body?.content === 'string' ? msg.body.content : null;
  return {
    id,
    receivedDateTime,
    message_id: msg.internetMessageId || headers['message-id'] || null,
    in_reply_to: headers['in-reply-to'] || null,
    references: splitReferences(headers.references),
    from_address: formatAddress(msg.from) || 'unknown@unknown',
    to_addresses: to,
    subject: msg.subject || '(no subject)',
    body_text: contentType === 'text' ? content : (contentType === 'html' ? null : content),
    body_html: contentType === 'html' ? content : null,
    headers: {
      auto_submitted: headers['auto-submitted'] || '',
      precedence: headers.precedence || '',
      x_autoreply: headers['x-autoreply'] || headers['x-auto-reply-from'] || '',
    },
  };
}

async function graphGet(accessToken: string, url: string): Promise<Record<string, unknown>> {
  const parsed = new URL(url);
  if (parsed.origin !== GRAPH_ORIGIN) {
    throw new Error('Graph request host is not allowed');
  }
  const res = await fetchPublicHttp(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
    },
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Microsoft Graph request failed (${res.status})`);
  }
  try {
    const data = JSON.parse(text);
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new Error('Microsoft Graph response is not an object');
    }
    return data as Record<string, unknown>;
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('Microsoft Graph')) throw err;
    throw new Error('Microsoft Graph response is not valid JSON');
  }
}

export async function probeGraphMailbox(opts: {
  accessToken: string;
  address: string;
  folder: string;
}): Promise<GraphMailboxProbe> {
  try {
    const folder = graphFolderId(opts.folder);
    const url = `${GRAPH_ORIGIN}/v1.0/users/${encodeURIComponent(opts.address)}/mailFolders/${encodeURIComponent(folder)}?$select=displayName,totalItemCount`;
    const data = await graphGet(opts.accessToken, url);
    const count = Number(data.totalItemCount || 0);
    const name = typeof data.displayName === 'string' ? data.displayName : folder;
    return {
      ok: true,
      message: `Graph login OK — folder "${name}" has ${Number.isFinite(count) ? count : 0} message(s)`,
      folder,
      message_count: Number.isFinite(count) ? count : 0,
    };
  } catch (err: unknown) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Microsoft Graph login failed',
      folder: opts.folder,
    };
  }
}

export async function listGraphMessagesSince(opts: {
  accessToken: string;
  address: string;
  folder: string;
  sinceIso: string;
  top?: number;
}): Promise<GraphInboundMessage[]> {
  const folder = graphFolderId(opts.folder);
  const top = Math.min(50, Math.max(1, opts.top ?? 50));
  const filter = encodeURIComponent(`receivedDateTime ge ${opts.sinceIso}`);
  let url = `${GRAPH_ORIGIN}/v1.0/users/${encodeURIComponent(opts.address)}/mailFolders/${encodeURIComponent(folder)}/messages`
    + `?$filter=${filter}&$orderby=receivedDateTime asc&$top=${top}`
    + `&$select=id,internetMessageId,receivedDateTime,subject,from,toRecipients,body,internetMessageHeaders`;
  const out: GraphInboundMessage[] = [];
  while (url) {
    const data = await graphGet(opts.accessToken, url);
    const values = Array.isArray(data.value) ? data.value as GraphMessage[] : [];
    for (const raw of values) {
      const mapped = mapGraphMessage(raw, opts.address);
      if (mapped) out.push(mapped);
    }
    const next = typeof data['@odata.nextLink'] === 'string' ? data['@odata.nextLink'] : '';
    url = next && out.length < 100 ? next : '';
  }
  return out;
}
