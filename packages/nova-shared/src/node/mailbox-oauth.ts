/* SPDX-License-Identifier: AGPL-3.0-only */
import { fetchPublicHttp } from './public-http-url';

export type MailboxTokenResult = {
  accessToken: string;
  expiresInSec: number;
};

export type ParsedMailboxOAuth = {
  username: string;
  accessToken?: string;
  tokenUrl: string;
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  scope: string;
  grantType: 'refresh_token' | 'client_credentials';
};

const tokenCache = new Map<string, { token: string; expiresAt: number }>();

function asRecord(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  return raw as Record<string, unknown>;
}

function str(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function parseJsonSecret(secret: string): Record<string, unknown> | null {
  const raw = secret.trim();
  if (!raw.startsWith('{')) return null;
  try {
    return asRecord(JSON.parse(raw));
  } catch {
    throw new Error('Mailbox credential secret is not valid JSON');
  }
}

export function looksLikeOauthMailboxSecret(secret: string, cfg: Record<string, unknown> = {}): boolean {
  if (str(cfg.auth) === 'oauth2' || str(cfg.auth) === 'oauth') return true;
  const parsed = parseJsonSecret(secret);
  if (!parsed) return false;
  const authType = (str(parsed.auth_type) || str(parsed.type) || str(parsed.auth)).toLowerCase();
  if (authType === 'oauth2' || authType === 'oauth' || authType === 'oauth2_client_credentials') return true;
  if (str(parsed.access_token) || str(parsed.accessToken)) return true;
  if (str(parsed.refresh_token) || str(parsed.refreshToken)) return true;
  if (str(parsed.token_url) && str(parsed.client_id)) return true;
  return false;
}

function microsoftTokenUrl(tenant: string): string {
  return `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/token`;
}

export function parseMailboxOAuthCredential(
  secret: string,
  cfg: Record<string, unknown>,
  mailboxAddress: string,
  kind: 'imap' | 'graph',
): ParsedMailboxOAuth {
  const parsed = parseJsonSecret(secret) || {};
  const username = str(parsed.username)
    || str(parsed.user)
    || str(cfg.user)
    || str(cfg.username)
    || mailboxAddress;
  const accessToken = str(parsed.access_token) || str(parsed.accessToken);
  const tenant = str(parsed.tenant_id) || str(parsed.tenant) || str(cfg.oauth_tenant_id) || str(cfg.tenant_id);
  const tokenUrl = str(parsed.token_url) || str(cfg.token_url) || (tenant ? microsoftTokenUrl(tenant) : '');
  const clientId = str(parsed.client_id);
  const clientSecret = str(parsed.client_secret);
  const refreshToken = str(parsed.refresh_token) || str(parsed.refreshToken);
  const defaultScope = kind === 'graph'
    ? 'https://graph.microsoft.com/.default'
    : 'https://outlook.office365.com/.default';
  const scope = str(parsed.scope) || str(cfg.scope) || defaultScope;
  const grantRaw = (str(parsed.grant_type) || str(cfg.grant_type)).toLowerCase();
  const grantType: ParsedMailboxOAuth['grantType'] = grantRaw === 'refresh_token' || (!grantRaw && refreshToken)
    ? 'refresh_token'
    : 'client_credentials';

  if (accessToken) {
    return {
      username,
      accessToken,
      tokenUrl: tokenUrl || 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
      clientId: clientId || 'static',
      clientSecret,
      refreshToken,
      scope,
      grantType,
    };
  }
  if (!tokenUrl || !clientId) {
    throw new Error('OAuth mailbox credential requires token_url (or tenant_id) and client_id');
  }
  if (grantType === 'refresh_token' && !refreshToken) {
    throw new Error('OAuth mailbox credential requires a refresh_token');
  }
  if (grantType === 'client_credentials' && !clientSecret) {
    throw new Error('OAuth mailbox credential requires a client_secret');
  }
  if (!username) {
    throw new Error('OAuth mailbox credential requires a username');
  }
  return {
    username,
    tokenUrl,
    clientId,
    clientSecret,
    refreshToken,
    scope,
    grantType,
  };
}

function cacheKey(parsed: ParsedMailboxOAuth): string {
  return [parsed.tokenUrl, parsed.clientId, parsed.scope, parsed.grantType, parsed.username].join('|');
}

export async function fetchMailboxAccessToken(parsed: ParsedMailboxOAuth): Promise<MailboxTokenResult> {
  if (parsed.accessToken) {
    return { accessToken: parsed.accessToken, expiresInSec: 300 };
  }
  const key = cacheKey(parsed);
  const cached = tokenCache.get(key);
  if (cached && cached.expiresAt > Date.now() + 30_000) {
    return {
      accessToken: cached.token,
      expiresInSec: Math.max(30, Math.floor((cached.expiresAt - Date.now()) / 1000)),
    };
  }

  const body = new URLSearchParams({
    grant_type: parsed.grantType,
    client_id: parsed.clientId,
    scope: parsed.scope,
  });
  if (parsed.clientSecret) body.set('client_secret', parsed.clientSecret);
  if (parsed.grantType === 'refresh_token') body.set('refresh_token', parsed.refreshToken);

  const res = await fetchPublicHttp(parsed.tokenUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: body.toString(),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`OAuth token request failed (${res.status})`);
  }
  let data: { access_token?: string; expires_in?: number };
  try {
    data = JSON.parse(text) as { access_token?: string; expires_in?: number };
  } catch {
    throw new Error('OAuth token response is not valid JSON');
  }
  if (!data.access_token) {
    throw new Error('OAuth token response did not include an access token');
  }
  const expiresInSec = Number.isFinite(data.expires_in) ? Math.max(60, Number(data.expires_in)) : 3600;
  tokenCache.set(key, { token: data.access_token, expiresAt: Date.now() + expiresInSec * 1000 });
  return { accessToken: data.access_token, expiresInSec };
}

export function clearMailboxTokenCache(): void {
  tokenCache.clear();
}
