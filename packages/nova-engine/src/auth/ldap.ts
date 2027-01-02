/* SPDX-License-Identifier: AGPL-3.0-only */
// LDAP / Active Directory bind and search for tenant directory sign-in.

import { Client } from 'ldapts';
import { assertPublicHost, UnsafeHttpUrlError } from '@nova-suite/shared/node';
import { db } from '../data/db';
import { config } from '../config';
import { loadTenantProvider } from '../tenancy/providers';

export type LdapConfig = {
  enabled: boolean;
  url: string;
  startTls: boolean;
  bindDn: string;
  bindPassword: string;
  baseDn: string;
  userFilter: string;
  emailAttribute: string;
  firstNameAttribute: string;
  lastNameAttribute: string;
  displayNameAttribute: string;
  autoProvision: boolean;
  defaultRole: string;
  tlsRejectUnauthorized: boolean;
};

export type LdapDirectoryUser = {
  dn: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  displayName: string;
};

const SYSTEM_USER_ID = '00000000-0000-0000-0000-000000000000';

export function escapeLdapFilter(value: string): string {
  return value.replace(/[\\*()\0]/g, (char) => `\\${char.charCodeAt(0).toString(16).padStart(2, '0')}`);
}

export function ldapUserFilter(template: string, email: string): string {
  const username = email.includes('@') ? email.slice(0, email.indexOf('@')) : email;
  return template
    .replaceAll('{{email}}', escapeLdapFilter(email))
    .replaceAll('{{username}}', escapeLdapFilter(username));
}

export function parseLdapUrl(raw: string): { url: string; hostname: string } {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error('LDAP URL is invalid');
  }
  if (parsed.protocol !== 'ldap:' && parsed.protocol !== 'ldaps:') {
    throw new Error('LDAP URL must start with ldap:// or ldaps://');
  }
  if (!parsed.hostname) throw new Error('LDAP URL is missing a host');
  return { url: raw, hostname: parsed.hostname };
}

function asBool(value: unknown, fallback = false): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') return value === 'true' || value === '1';
  return fallback;
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

export async function decryptSecret(enc: unknown): Promise<string> {
  if (enc == null || enc === '') return '';
  if (!config.credentials.masterKey || config.credentials.masterKey.length < 16) {
    throw new Error('CREDENTIALS_MASTER_KEY is not set or is too short (min 16 characters)');
  }
  const hex = typeof enc === 'string' ? enc.replace(/^\\x/, '') : Buffer.isBuffer(enc) ? enc.toString('hex') : '';
  if (!hex) return '';
  const row = await db.getOne<{ secret: string }>(
    `SELECT pgp_sym_decrypt(decode($1, 'hex'), $2::text)::text AS secret`,
    [hex, config.credentials.masterKey],
  );
  return row?.secret ?? '';
}

async function decryptBindPassword(_tenantId: string, enc: unknown): Promise<string> {
  return decryptSecret(enc);
}

export async function encryptSecret(plain: string): Promise<string> {
  if (!config.credentials.masterKey || config.credentials.masterKey.length < 16) {
    throw new Error('CREDENTIALS_MASTER_KEY is not set or is too short (min 16 characters)');
  }
  const row = await db.getOne<{ enc: string }>(
    `SELECT encode(pgp_sym_encrypt($1::text, $2::text), 'hex') AS enc`,
    [plain, config.credentials.masterKey],
  );
  if (!row?.enc) throw new Error('Failed to encrypt secret');
  return row.enc;
}

export function publicLdapConfig(stored: Record<string, unknown> | null): Omit<LdapConfig, 'bindPassword'> & { bindPasswordSet: boolean } {
  return {
    enabled: asBool(stored?.enabled),
    url: asString(stored?.url),
    startTls: asBool(stored?.startTls),
    bindDn: asString(stored?.bindDn),
    bindPasswordSet: Boolean(stored?.bindPasswordEnc),
    baseDn: asString(stored?.baseDn),
    userFilter: asString(stored?.userFilter, '(|(mail={{email}})(userPrincipalName={{email}})(sAMAccountName={{username}}))'),
    emailAttribute: asString(stored?.emailAttribute, 'mail'),
    firstNameAttribute: asString(stored?.firstNameAttribute, 'givenName'),
    lastNameAttribute: asString(stored?.lastNameAttribute, 'sn'),
    displayNameAttribute: asString(stored?.displayNameAttribute, 'displayName'),
    autoProvision: asBool(stored?.autoProvision, true),
    defaultRole: asString(stored?.defaultRole, 'user') || 'user',
    tlsRejectUnauthorized: stored?.tlsRejectUnauthorized !== false,
  };
}

export async function loadLdapConfig(tenantId: string): Promise<LdapConfig | null> {
  const stored = await loadTenantProvider(tenantId, 'ldap').catch(() => null);
  if (!stored || !asBool(stored.enabled)) return null;
  const bindPassword = stored.bindPasswordEnc
    ? await db.withTenantContext(tenantId, SYSTEM_USER_ID, 'admin', () => decryptBindPassword(tenantId, stored.bindPasswordEnc))
    : asString(stored.bindPassword);
  const view = publicLdapConfig(stored);
  return { ...view, bindPassword };
}

async function withClient<T>(cfg: LdapConfig, fn: (client: Client) => Promise<T>): Promise<T> {
  const { hostname } = parseLdapUrl(cfg.url);
  try {
    await assertPublicHost(hostname);
  } catch (err) {
    if (err instanceof UnsafeHttpUrlError) {
      throw new Error('LDAP host is not allowed. Add it to NOVA_PRIVATE_HOST_ALLOWLIST for an internal directory.', { cause: err });
    }
    throw err;
  }
  const client = new Client({
    url: cfg.url,
    timeout: 8000,
    connectTimeout: 8000,
    tlsOptions: { rejectUnauthorized: cfg.tlsRejectUnauthorized },
  });
  try {
    if (cfg.startTls && cfg.url.startsWith('ldap://')) {
      await client.startTLS({ rejectUnauthorized: cfg.tlsRejectUnauthorized });
    }
    return await fn(client);
  } finally {
    await client.unbind().catch(() => undefined);
  }
}

function attr(entry: Record<string, unknown>, name: string): string {
  const value = entry[name];
  if (Array.isArray(value)) return String(value[0] ?? '');
  if (Buffer.isBuffer(value)) return value.toString('utf8');
  return value == null ? '' : String(value);
}

function toDirectoryUser(entry: Record<string, unknown>, cfg: LdapConfig, fallbackEmail: string): LdapDirectoryUser | null {
  const dn = String(entry.dn || '');
  if (!dn) return null;
  const email = (attr(entry, cfg.emailAttribute) || fallbackEmail).trim().toLowerCase();
  if (!email) return null;
  const firstName = attr(entry, cfg.firstNameAttribute) || null;
  const lastName = attr(entry, cfg.lastNameAttribute) || null;
  const displayName = attr(entry, cfg.displayNameAttribute)
    || [firstName, lastName].filter(Boolean).join(' ')
    || email;
  return { dn, email, firstName, lastName, displayName };
}

export async function findLdapUser(cfg: LdapConfig, email: string): Promise<LdapDirectoryUser | null> {
  return withClient(cfg, async (client) => {
    if (cfg.bindDn) await client.bind(cfg.bindDn, cfg.bindPassword);
    const { searchEntries } = await client.search(cfg.baseDn, {
      scope: 'sub',
      filter: ldapUserFilter(cfg.userFilter, email),
      attributes: [
        cfg.emailAttribute,
        cfg.firstNameAttribute,
        cfg.lastNameAttribute,
        cfg.displayNameAttribute,
        'dn',
      ],
      sizeLimit: 2,
    });
    if (searchEntries.length !== 1) return null;
    return toDirectoryUser(searchEntries[0] as unknown as Record<string, unknown>, cfg, email);
  });
}

export async function bindLdapUser(cfg: LdapConfig, dn: string, password: string): Promise<boolean> {
  if (!password) return false;
  try {
    await withClient(cfg, async (client) => {
      await client.bind(dn, password);
    });
    return true;
  } catch {
    return false;
  }
}

export async function authenticateLdap(
  cfg: LdapConfig,
  email: string,
  password: string,
): Promise<LdapDirectoryUser | null> {
  const directoryUser = await findLdapUser(cfg, email);
  if (!directoryUser) return null;
  const ok = await bindLdapUser(cfg, directoryUser.dn, password);
  return ok ? directoryUser : null;
}

export async function testLdapConnection(cfg: LdapConfig): Promise<{ ok: true; sampleCount: number }> {
  return withClient(cfg, async (client) => {
    if (cfg.bindDn) await client.bind(cfg.bindDn, cfg.bindPassword);
    const { searchEntries } = await client.search(cfg.baseDn, {
      scope: 'sub',
      filter: '(objectClass=*)',
      attributes: ['dn'],
      sizeLimit: 1,
    });
    return { ok: true as const, sampleCount: searchEntries.length };
  });
}

export async function searchLdapUsers(cfg: LdapConfig, limit = 500): Promise<LdapDirectoryUser[]> {
  return withClient(cfg, async (client) => {
    if (cfg.bindDn) await client.bind(cfg.bindDn, cfg.bindPassword);
    const { searchEntries } = await client.search(cfg.baseDn, {
      scope: 'sub',
      filter: cfg.userFilter.includes('{{')
        ? '(|(mail=*)(userPrincipalName=*)(sAMAccountName=*))'
        : cfg.userFilter,
      attributes: [
        cfg.emailAttribute,
        cfg.firstNameAttribute,
        cfg.lastNameAttribute,
        cfg.displayNameAttribute,
      ],
      sizeLimit: limit,
      paged: { pageSize: 100 },
    });
    const users: LdapDirectoryUser[] = [];
    for (const entry of searchEntries) {
      const mapped = toDirectoryUser(entry as unknown as Record<string, unknown>, cfg, '');
      if (mapped) users.push(mapped);
    }
    return users;
  });
}
