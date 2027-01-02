/* SPDX-License-Identifier: AGPL-3.0-only */
import { Router, Request, Response, NextFunction } from 'express';
import { db } from '../../data/db';
import { config } from '../../config';
import {
  authenticate,
  requireRole,
  setTenantRLS,
  releaseTenantClient,
  getRequestClient,
  releaseRequestClientNow,
} from '../../middleware/auth';
import { AppError, BadRequest } from '../../middleware/errorHandler';
import { ENTITY_DEFS } from '../import/entity-defs';
import { startDataSourceSync, cancelDataSourceSchedule } from '../../temporal/workflows';
import { enqueueDataSourceScheduleStartJob } from '../../temporal/workflow-start-queue';
import {
  assertPublicHost,
  assertPublicHttpUrl,
  fetchPublicHttp,
  fetchValidatedPublicHttp,
  loadCredentialSecretsBySlugs,
  UnsafeHttpUrlError,
} from '@nova-suite/shared/node';
import { createIntuneConnector } from '../../discovery/intune';
import { createJamfConnector } from '../../discovery/jamf';
import { persistDiscoveredDevices } from '../../discovery/sync';
import type { DiscoveredDevice, DiscoverySyncResult } from '../../discovery/types';

const router = Router();
router.use(authenticate, requireRole('admin'), setTenantRLS, releaseTenantClient);

type SourceType = 'csv_url' | 'json_url' | 'rest_api' | 'sftp' | 'intune' | 'jamf';
type SourceConfig = {
  url?: string;
  headers?: Record<string, string>;
  json_path?: string;
  credential_slug?: string;
  /** Entra tenant id for Intune (alias: azure_tenant_id). */
  tenant_id?: string;
  azure_tenant_id?: string;
  client_id?: string;
  client_secret?: string;
  class_name?: string;
  create_assets?: boolean;
  /** Jamf Pro base URL, e.g. https://example.jamfcloud.com */
  jamf_url?: string;
  username?: string;
  password?: string;
  auth_type?: 'none' | 'bearer' | 'basic' | 'oauth2';
  bearer_token?: string;
  basic_username?: string;
  basic_password?: string;
  oauth2_token_url?: string;
  oauth2_client_id?: string;
  oauth2_client_secret?: string;
  oauth2_scope?: string;
  oauth2_grant_type?: string;
  pagination?: {
    enabled?: boolean;
    mode?: 'page' | 'offset';
    page_param?: string;
    page_start?: number;
    page_size_param?: string;
    page_size?: number;
    offset_param?: string;
    offset_start?: number;
    limit_param?: string;
    limit?: number;
    max_pages?: number;
  };
  sftp_host?: string;
  sftp_port?: number;
  sftp_username?: string;
  sftp_password?: string;
  sftp_private_key?: string;
  sftp_path?: string;
  sftp_file_type?: 'csv' | 'json';
};

function detectDelimiter(headerLine: string): string {
  const candidates = [',', ';', '\t', '|'];
  let best = ',';
  let bestCount = 0;
  for (const delim of candidates) {
    let count = 0;
    let inQuotes = false;
    for (const ch of headerLine) {
      if (ch === '"') inQuotes = !inQuotes;
      else if (ch === delim && !inQuotes) count++;
    }
    if (count > bestCount) {
      best = delim;
      bestCount = count;
    }
  }
  return best;
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') { current += '"'; i++; }
      else inQuotes = !inQuotes;
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function parseCsvPreview(text: string): Record<string, string>[] {
  const clean = text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text;
  const lines = clean.split('\n').map((l) => l.replace(/\r$/, '')).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return [];
  const delimiter = detectDelimiter(lines[0]);
  const headers = splitCsvLine(lines[0], delimiter).map((h) => h.trim());
  const rows: Record<string, string>[] = [];
  for (let i = 1; i < lines.length && rows.length < 5; i++) {
    const values = splitCsvLine(lines[i], delimiter);
    const row: Record<string, string> = {};
    headers.forEach((h, idx) => { row[h] = (values[idx] || '').trim(); });
    rows.push(row);
  }
  return rows;
}

function pickJsonPath(input: unknown, jsonPath?: string): unknown {
  if (!jsonPath) return input;
  let data = input;
  for (const part of jsonPath.split('.')) {
    if (data && typeof data === 'object' && part in (data as Record<string, unknown>)) {
      data = (data as Record<string, unknown>)[part];
    }
  }
  return data;
}

function rowsFromJsonItems(items: unknown[]): Record<string, string>[] {
  return items.slice(0, 5).map((item) => {
    const row: Record<string, string> = {};
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      for (const [k, v] of Object.entries(item as Record<string, unknown>)) {
        row[k] = v == null ? '' : String(v);
      }
    } else {
      row.value = item == null ? '' : String(item);
    }
    return row;
  });
}

function coerceJsonPreview(picked: unknown, jsonPath?: string): unknown[] {
  if (Array.isArray(picked)) return picked;
  // Single object → one sample row
  if (picked && typeof picked === 'object') {
    const record = picked as Record<string, unknown>;
    const preferredKeys = ['data', 'items', 'results', 'records', 'rows', 'value'];
    for (const key of preferredKeys) {
      if (Array.isArray(record[key])) return record[key] as unknown[];
    }
    const arrayValue = Object.values(record).find((value) => Array.isArray(value));
    if (arrayValue) return arrayValue as unknown[];
    return [record];
  }
  throw BadRequest(
    jsonPath
      ? `JSON path "${jsonPath}" did not resolve to an array or object`
      : 'JSON response is not an array or object (set json_path if rows are nested)',
  );
}

function parseJsonPreview(text: string, jsonPath?: string): Record<string, string>[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid JSON';
    throw BadRequest(`Invalid JSON from source: ${message}`);
  }
  const picked = pickJsonPath(parsed, jsonPath);
  return rowsFromJsonItems(coerceJsonPreview(picked, jsonPath));
}

function inferFileType(path: string): 'csv' | 'json' {
  const ext = path.split('.').pop()?.toLowerCase();
  return ext === 'json' ? 'json' : 'csv';
}

function normalizeKey(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function buildSuggestedMapping(entityType: string, detectedColumns: string[]): Record<string, string> {
  const entity = ENTITY_DEFS[entityType as keyof typeof ENTITY_DEFS];
  if (!entity) return {};
  const byNorm = new Map(detectedColumns.map((c) => [normalizeKey(c), c]));
  const usedSources = new Set<string>();
  const out: Record<string, string> = {};
  for (const field of entity.fields) {
    const candidates = [field.key, ...(field.aliases || [])];
    let matched: string | undefined;
    for (const candidate of candidates) {
      const direct = detectedColumns.find((c) => c.toLowerCase() === candidate.toLowerCase());
      if (direct && !usedSources.has(direct)) {
        matched = direct;
        break;
      }
      const byKey = byNorm.get(normalizeKey(candidate));
      if (byKey && !usedSources.has(byKey)) {
        matched = byKey;
        break;
      }
    }
    if (matched) {
      out[matched] = field.key;
      usedSources.add(matched);
    }
  }
  return out;
}

function basicAuthHeader(username: string, password: string): string {
  // RFC 7617: user-id:password as UTF-8, then Base64. Do not URL-encode.
  return `Basic ${Buffer.from(`${username}:${password}`, 'utf8').toString('base64')}`;
}

async function applyHttpAuthHeaders(sourceConfig: SourceConfig, headers: Record<string, string>): Promise<void> {
  if (sourceConfig.auth_type === 'oauth2') {
    const token = await fetchOAuth2Token(sourceConfig);
    headers.Authorization = `Bearer ${token}`;
    return;
  }
  if (sourceConfig.auth_type === 'bearer' && sourceConfig.bearer_token) {
    headers.Authorization = `Bearer ${sourceConfig.bearer_token}`;
    return;
  }
  if (sourceConfig.auth_type === 'basic') {
    const username = (sourceConfig.basic_username ?? '').trim();
    // Do not trim password — leading/trailing spaces can be significant.
    const password = sourceConfig.basic_password ?? '';
    if (!username) throw BadRequest('Basic auth requires a username');
    if (!password && !sourceConfig.credential_slug) {
      throw BadRequest('Basic auth requires a password (or a credential_slug for the password)');
    }
    headers.Authorization = basicAuthHeader(username, password);
  }
}

async function fetchOAuth2Token(cfg: SourceConfig): Promise<string> {
  if (!cfg.oauth2_token_url || !cfg.oauth2_client_id || !cfg.oauth2_client_secret) {
    throw BadRequest('OAuth2 requires token URL, client ID, and client secret');
  }
  const params = new URLSearchParams({
    grant_type: cfg.oauth2_grant_type || 'client_credentials',
    client_id: cfg.oauth2_client_id,
    client_secret: cfg.oauth2_client_secret,
  });
  if (cfg.oauth2_scope) params.set('scope', cfg.oauth2_scope);
  let response: globalThis.Response;
  try {
    response = await fetchPublicHttp(cfg.oauth2_token_url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: params.toString(),
    });
  } catch (err) {
    if (err instanceof UnsafeHttpUrlError) throw BadRequest(err.message);
    const message = err instanceof Error ? err.message : 'network error';
    throw BadRequest(`OAuth2 token request failed: ${message}`);
  }
  const text = await response.text();
  if (!response.ok) {
    throw BadRequest(`OAuth2 token request failed: ${response.status} ${response.statusText}`);
  }
  let data: { access_token?: string };
  try {
    data = JSON.parse(text) as { access_token?: string };
  } catch {
    throw BadRequest('OAuth2 token response was not valid JSON');
  }
  if (!data.access_token) throw BadRequest('OAuth2 response missing access_token');
  return data.access_token;
}

async function fetchSftpPreview(cfg: SourceConfig): Promise<{ rows: Record<string, string>[]; contentType: string }> {
  if (!cfg.sftp_host || !cfg.sftp_username || !cfg.sftp_path) {
    throw BadRequest('SFTP config requires host, username, and file path');
  }
  let pinned: { address: string; family: 4 | 6 };
  try {
    pinned = await assertPublicHost(cfg.sftp_host);
  } catch (err) {
    if (err instanceof UnsafeHttpUrlError) {
      throw BadRequest(`SFTP host rejected: ${err.message}`);
    }
    throw err;
  }
  // Lazy-load native client so non-SFTP tests do not depend on it.
  const { default: SftpClient } = await import('ssh2-sftp-client');
  const sftp = new SftpClient();
  try {
    const connectOpts: Record<string, unknown> = {
      host: pinned.address,
      port: cfg.sftp_port || 22,
      username: cfg.sftp_username,
    };
    if (cfg.sftp_private_key) connectOpts.privateKey = cfg.sftp_private_key;
    else if (cfg.sftp_password) connectOpts.password = cfg.sftp_password;
    await sftp.connect(connectOpts);
    const buffer = await sftp.get(cfg.sftp_path) as Buffer;
    const text = buffer.toString('utf-8');
    const fileType = cfg.sftp_file_type || inferFileType(cfg.sftp_path);
    if (fileType === 'json') {
      return { rows: parseJsonPreview(text, cfg.json_path), contentType: 'application/json' };
    }
    return { rows: parseCsvPreview(text), contentType: 'text/csv' };
  } catch (err) {
    if (err instanceof AppError) throw err;
    const message = err instanceof Error ? err.message : 'SFTP connection failed';
    throw BadRequest(`SFTP preview failed: ${message}`);
  } finally {
    try {
      await sftp.end();
    } catch {
      // ignore disconnect errors after a failed connect/get
    }
  }
}

async function resolveCredentialForDataSourcePreview(
  sourceConfig: SourceConfig,
  tenantId: string,
  userId: string,
): Promise<SourceConfig> {
  const slug = sourceConfig.credential_slug?.trim();
  if (!slug) return sourceConfig;
  if (!config.credentials.masterKey || config.credentials.masterKey.length < 16) {
    throw BadRequest('CREDENTIALS_MASTER_KEY is not set or too short on the API server');
  }
  try {
    return await db.withTenantTransaction(tenantId, userId, 'admin', async (client) => {
      const r = await client.query<{ secret: string }>(
        `SELECT pgp_sym_decrypt(secret_enc, $1)::text AS secret
         FROM tenant_credentials
         WHERE tenant_id = current_tenant_id() AND slug = $2`,
        [config.credentials.masterKey, slug],
      );
      if (r.rows.length === 0) throw BadRequest(`Unknown credential slug: ${slug}`);
      const secret = r.rows[0].secret;
      const next: SourceConfig = { ...sourceConfig };
      if (next.auth_type === 'oauth2') {
        next.oauth2_client_secret = secret;
      } else if (next.auth_type === 'basic') {
        next.basic_password = secret;
      } else {
        next.bearer_token = secret;
        if (!next.auth_type || next.auth_type === 'none') next.auth_type = 'bearer';
      }
      // Intune / Jamf store the app secret under credential_slug.
      if (!next.client_secret) next.client_secret = secret;
      if (!next.password) next.password = secret;
      if (next.sftp_host && !next.sftp_private_key) {
        next.sftp_password = secret;
      }
      return next;
    });
  } catch (err) {
    if (err instanceof AppError) throw err;
    const message = err instanceof Error ? err.message : 'credential lookup failed';
    throw BadRequest(`Failed to resolve credential "${slug}": ${message}`);
  }
}

function isDiscoverySource(sourceType: string | undefined): boolean {
  return sourceType === 'intune' || sourceType === 'jamf';
}

function intuneConnectorFromConfig(cfg: SourceConfig) {
  return createIntuneConnector({
    tenantId: cfg.azure_tenant_id || cfg.tenant_id || '',
    clientId: cfg.client_id || cfg.oauth2_client_id || '',
    clientSecret: cfg.client_secret || cfg.oauth2_client_secret || '',
  });
}

function jamfConnectorFromConfig(cfg: SourceConfig) {
  return createJamfConnector({
    url: cfg.jamf_url || cfg.url || '',
    username: cfg.username || cfg.basic_username || '',
    password: cfg.password || cfg.basic_password || cfg.client_secret || '',
    clientId: cfg.client_id || cfg.oauth2_client_id || '',
    clientSecret: cfg.client_secret || cfg.oauth2_client_secret || '',
  });
}

function discoveryConnectorFromConfig(sourceType: string, cfg: SourceConfig) {
  return sourceType === 'jamf' ? jamfConnectorFromConfig(cfg) : intuneConnectorFromConfig(cfg);
}

function devicesToPreviewRows(devices: DiscoveredDevice[]): Record<string, string>[] {
  return devices.slice(0, 5).map((d) => ({
    id: d.externalId,
    deviceName: d.name,
    serialNumber: d.serialNumber || '',
    manufacturer: d.manufacturer || '',
    model: d.model || '',
    operatingSystem: d.operatingSystem || '',
    azureADDeviceId: d.externalIdSecondary || '',
  }));
}

async function runDiscoverySync(opts: {
  tenantId: string;
  userId: string;
  roles: string;
  sourceType: string;
  cfg: SourceConfig;
  dryRun: boolean;
  createAssets: boolean;
  className: string;
  fullSync: boolean;
}) {
  const connector = discoveryConnectorFromConfig(opts.sourceType, opts.cfg);
  const devices = await connector.fetchDevices({ dryRun: opts.dryRun });
  if (opts.dryRun) {
    return {
      connector: connector.name,
      dryRun: true,
      fetched: devices.length,
      cisUpserted: 0,
      assetsUpserted: 0,
      cisRetired: 0,
      assetsRetired: 0,
      errors: [] as string[],
      sample: devices.slice(0, 5),
    };
  }
  return db.withTenantContext(opts.tenantId, opts.userId, opts.roles, (client) =>
    persistDiscoveredDevices(client, connector.name, devices, {
      createAssets: opts.createAssets,
      className: opts.className,
      fullSync: opts.fullSync,
    }),
  );
}

/** Persist last-run fields after the request client has been released. */
async function recordDiscoveryDataSourceRun(opts: {
  tenantId: string;
  userId: string;
  roles: string;
  dataSourceId: string;
  startedAt: Date;
  result?: DiscoverySyncResult;
  errorMessage?: string;
}): Promise<void> {
  const errors = opts.result?.errors ?? (opts.errorMessage ? [opts.errorMessage] : []);
  const status = errors.length > 0 ? 'failed' : 'completed';
  const fetched = opts.result?.fetched ?? 0;
  const committed = (opts.result?.cisUpserted ?? 0) + (opts.result?.assetsUpserted ?? 0);
  await db.withTenantContext(opts.tenantId, opts.userId, opts.roles, async (client) => {
    await client.query(
      `UPDATE data_sources
       SET last_run_at = now(), last_run_status = $2
       WHERE id = $1 AND tenant_id = $3`,
      [opts.dataSourceId, status, opts.tenantId],
    );
    await client.query(
      `INSERT INTO data_source_runs (
         data_source_id, tenant_id, status, trigger_type,
         total_rows, committed_rows, error_rows, skipped_rows,
         error_message, error_samples, run_meta, started_at, completed_at
       ) VALUES (
         $1, $2, $3, 'manual',
         $4, $5, $6, 0,
         $7, $8::jsonb, $9::jsonb, $10, now()
       )`,
      [
        opts.dataSourceId,
        opts.tenantId,
        status,
        fetched,
        committed,
        errors.length,
        errors[0] || null,
        JSON.stringify(errors.slice(0, 20).map((error, index) => ({
          row_index: index + 1,
          error,
          data: {},
        }))),
        JSON.stringify({
          connector: opts.result?.connector ?? null,
          dryRun: opts.result?.dryRun ?? false,
          cisUpserted: opts.result?.cisUpserted ?? 0,
          assetsUpserted: opts.result?.assetsUpserted ?? 0,
          cisRetired: opts.result?.cisRetired ?? 0,
          assetsRetired: opts.result?.assetsRetired ?? 0,
        }),
        opts.startedAt.toISOString(),
      ],
    );
  });
}

// ─── POST /api/datasources/discovery/intune/sync ───
// Admin-triggered Intune discovery. Prefer this connector over ad-hoc REST;
// generic CSV/JSON/REST data-source import remains the fallback for other MDMs.
router.post('/discovery/intune/sync', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const body = req.body || {};
    const dryRun = body.dry_run === true;
    const createAssets = body.create_assets !== false;
    const className = typeof body.class_name === 'string' && body.class_name.trim()
      ? body.class_name.trim()
      : 'laptop';

    let clientSecret = typeof body.client_secret === 'string' ? body.client_secret : '';
    const slug = typeof body.credential_slug === 'string' ? body.credential_slug.trim() : '';
    if (slug) {
      const secrets = await loadCredentialSecretsBySlugs(
        getRequestClient(req),
        config.credentials.masterKey,
        req.user!.tenant_id,
        [slug],
      );
      clientSecret = secrets[slug] || clientSecret;
    }

    const connector = createIntuneConnector({
      tenantId: body.azure_tenant_id || body.tenant_id || '',
      clientId: body.client_id || '',
      clientSecret,
    });
    await releaseRequestClientNow(req);
    const devices = await connector.fetchDevices({ dryRun });
    if (dryRun) {
      res.json({
        connector: connector.name,
        dryRun: true,
        fetched: devices.length,
        cisUpserted: 0,
        assetsUpserted: 0,
        cisRetired: 0,
        assetsRetired: 0,
        errors: [],
        sample: devices.slice(0, 5),
      });
      return;
    }
    const result = await db.withTenantContext(req.user!.tenant_id, req.user!.id, req.user!.roles.join(','), (client) =>
      persistDiscoveredDevices(client, connector.name, devices, {
        createAssets,
        className,
        fullSync: body.full_sync === true,
      }),
    );
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// ─── POST /api/datasources/discovery/jamf/sync ───
router.post('/discovery/jamf/sync', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const body = req.body || {};
    const dryRun = body.dry_run === true;
    const createAssets = body.create_assets !== false;
    const className = typeof body.class_name === 'string' && body.class_name.trim()
      ? body.class_name.trim()
      : 'laptop';

    let password = typeof body.password === 'string' ? body.password : '';
    let clientSecret = typeof body.client_secret === 'string' ? body.client_secret : '';
    const slug = typeof body.credential_slug === 'string' ? body.credential_slug.trim() : '';
    if (slug) {
      const secrets = await loadCredentialSecretsBySlugs(
        getRequestClient(req),
        config.credentials.masterKey,
        req.user!.tenant_id,
        [slug],
      );
      password = secrets[slug] || password;
      clientSecret = secrets[slug] || clientSecret;
    }

    const cfg: SourceConfig = {
      jamf_url: body.jamf_url || body.url || '',
      url: body.url || body.jamf_url || '',
      username: body.username || '',
      password,
      client_id: body.client_id || '',
      client_secret: clientSecret,
    };
    await releaseRequestClientNow(req);
    const result = await runDiscoverySync({
      tenantId: req.user!.tenant_id,
      userId: req.user!.id,
      roles: req.user!.roles.join(','),
      sourceType: 'jamf',
      cfg,
      dryRun,
      createAssets,
      className,
      fullSync: body.full_sync === true,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// ─── POST /api/datasources/test-source ───
// Returns HTTP 200 with either `{ result }` or `{ error }` so the browser does
// not log a failed network request for expected config/source failures.
router.post('/test-source', async (req: Request, res: Response, next: NextFunction) => {
  const fail = (message: string) => {
    res.json({ error: message });
  };

  try {
    const sourceType = req.body?.source_type as SourceType;
    let sourceConfig = (req.body?.source_config || {}) as SourceConfig;
    sourceConfig = await resolveCredentialForDataSourcePreview(
      sourceConfig,
      req.user!.tenant_id,
      req.user!.id,
    );
    const entityType = String(req.body?.entity_type || '');

    if (!sourceType) { fail('source_type is required'); return; }
    let rows: Record<string, string>[] = [];
    let contentType = '';
    if (isDiscoverySource(sourceType)) {
      const connector = discoveryConnectorFromConfig(sourceType, sourceConfig);
      const devices = await connector.fetchDevices({ dryRun: true });
      rows = devicesToPreviewRows(devices);
      contentType = `application/json; connector=${sourceType}`;
    } else if (sourceType === 'sftp') {
      const r = await fetchSftpPreview(sourceConfig);
      rows = r.rows;
      contentType = r.contentType;
    } else {
      if (!sourceConfig.url) { fail('source_config.url is required'); return; }
      const headers: Record<string, string> = { ...(sourceConfig.headers || {}) };
      if (sourceType === 'json_url' || sourceType === 'rest_api') {
        headers.Accept = headers.Accept || 'application/json';
      }
      await applyHttpAuthHeaders(sourceConfig, headers);

      const requestUrl = await assertPublicHttpUrl(sourceConfig.url);
      if (sourceType === 'rest_api' && sourceConfig.pagination?.enabled) {
        const p = sourceConfig.pagination;
        const mode = p.mode === 'offset' ? 'offset' : 'page';
        const safeParam = (name: string, fallback: string) => {
          const value = (name || fallback).trim();
          if (!/^[A-Za-z0-9._-]{1,64}$/.test(value)) {
            throw BadRequest(`Invalid pagination parameter name: ${value}`);
          }
          return value;
        };
        if (mode === 'page') {
          requestUrl.searchParams.set(safeParam(p.page_param || 'page', 'page'), String(p.page_start ?? 1));
          requestUrl.searchParams.set(safeParam(p.page_size_param || 'limit', 'limit'), String(p.page_size ?? 100));
        } else {
          requestUrl.searchParams.set(safeParam(p.offset_param || 'offset', 'offset'), String(p.offset_start ?? 0));
          requestUrl.searchParams.set(safeParam(p.limit_param || 'limit', 'limit'), String(p.limit ?? 100));
        }
      }

      let response: globalThis.Response;
      try {
        response = await fetchValidatedPublicHttp(requestUrl, { headers });
      } catch (err) {
        if (err instanceof UnsafeHttpUrlError) {
          fail(err.message);
          return;
        }
        const message = err instanceof Error ? err.message : 'network error';
        fail(`Source request failed: ${message}`);
        return;
      }
      contentType = response.headers.get('content-type') || '';
      const text = await response.text();
      if (!response.ok) {
        const preview = text.slice(0, 300).replace(/\s+/g, ' ').trim();
        const authNote = headers.Authorization
          ? `Auth: ${sourceConfig.auth_type || 'custom'} header was sent.`
          : 'Auth: no Authorization header was sent.';
        fail(
          `Source request failed: ${response.status} ${response.statusText}. ${authNote} Preview: ${preview}`,
        );
        return;
      }
      rows = (sourceType === 'csv_url' && !contentType.includes('json'))
        ? parseCsvPreview(text)
        : parseJsonPreview(text, sourceConfig.json_path);
    }

    const detectedColumns = rows.length > 0 ? Object.keys(rows[0]) : [];
    const suggestedMapping = entityType ? buildSuggestedMapping(entityType, detectedColumns) : {};

    res.json({
      result: {
        detected_columns: detectedColumns,
        sample_rows: rows,
        suggested_mapping: suggestedMapping,
        content_type: contentType,
      },
    });
  } catch (err) {
    if (err instanceof UnsafeHttpUrlError || err instanceof AppError) {
      fail(err.message);
      return;
    }
    next(err);
  }
});

// ─── GET /api/datasources ───
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const tenantId = req.user!.tenant_id;
    const rows = await db.getMany(
      `SELECT ds.*, u.display_name AS created_by_name
       FROM data_sources ds
       LEFT JOIN users u ON u.id = ds.created_by
       WHERE ds.tenant_id = $1
       ORDER BY ds.name`,
      [tenantId],
    );
    res.json({ data_sources: rows });
  } catch (err) { next(err); }
});

// ─── GET /api/datasources/entity-types ───
router.get('/entity-types', (_req: Request, res: Response) => {
  const entities = Object.values(ENTITY_DEFS).map((e) => ({
    key: e.key,
    label: e.label,
    fields: e.fields.map((f) => ({ key: f.key, label: f.label, required: !!f.required })),
  }));
  res.json({ entities });
});

// ─── GET /api/datasources/:id ───
router.get('/:id', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const tenantId = req.user!.tenant_id;
    const row = await db.getOne(
      `SELECT * FROM data_sources WHERE id = $1 AND tenant_id = $2`,
      [req.params.id, tenantId],
    );
    if (!row) { res.status(404).json({ error: 'Data source not found' }); return; }
    res.json({ data_source: row });
  } catch (err) { next(err); }
});

// ─── POST /api/datasources ───
router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const tenantId = req.user!.tenant_id;
    const {
      name, description, entity_type, source_type, source_config,
      column_mapping, schedule_cron, schedule_enabled, import_mode, upsert_key,
    } = req.body;

    if (!name || !entity_type) {
      res.status(400).json({ error: 'name and entity_type are required' }); return;
    }

    // Discovery connectors run engine-side; Temporal schedule is unsupported.
    const resolvedType = source_type || 'csv_url';
    const resolvedSchedule = isDiscoverySource(resolvedType) ? false : !!schedule_enabled;

    const result = await db.getOne<{ id: string }>(
      `INSERT INTO data_sources (
        tenant_id, name, description, entity_type, source_type, source_config,
        column_mapping, schedule_cron, schedule_enabled, import_mode, upsert_key, created_by
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
      RETURNING id`,
      [
        tenantId, name, description || null, entity_type,
        resolvedType,
        JSON.stringify(source_config || {}),
        JSON.stringify(column_mapping || {}),
        schedule_cron || '0 2 * * *',
        resolvedSchedule,
        import_mode || 'insert',
        upsert_key || null,
        req.user!.id,
      ],
    );

    if (resolvedSchedule && result) {
      try {
        await enqueueDataSourceScheduleStartJob({
          dataSourceId: result.id,
          tenantId,
          cronSchedule: schedule_cron || '0 2 * * *',
        });
      } catch { /* don't fail creation if Temporal is unavailable */ }
    }

    res.status(201).json({ id: result!.id });
  } catch (err) { next(err); }
});

// ─── PATCH /api/datasources/:id ───
router.patch('/:id', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const tenantId = req.user!.tenant_id;
    const dsId = req.params.id;

    const existing = await db.getOne<{
      id: string;
      schedule_enabled: boolean;
      schedule_cron: string;
      source_type: string;
    }>(
      `SELECT id, schedule_enabled, schedule_cron, source_type
       FROM data_sources WHERE id = $1 AND tenant_id = $2`,
      [dsId, tenantId],
    );
    if (!existing) { res.status(404).json({ error: 'Data source not found' }); return; }

    const nextSourceType = String(req.body.source_type ?? existing.source_type);
    if (isDiscoverySource(nextSourceType)) {
      req.body.schedule_enabled = false;
    }

    const allowed = [
      'name', 'description', 'entity_type', 'source_type', 'source_config',
      'column_mapping', 'schedule_cron', 'schedule_enabled', 'import_mode', 'upsert_key',
    ];
    const sets: string[] = [];
    const params: unknown[] = [];
    let idx = 0;

    for (const key of allowed) {
      if (req.body[key] !== undefined) {
        idx++;
        sets.push(`${key} = $${idx}`);
        const val = req.body[key];
        params.push(
          (key === 'source_config' || key === 'column_mapping') ? JSON.stringify(val) : val,
        );
      }
    }

    if (sets.length === 0) { res.json({ success: true }); return; }

    idx++;
    params.push(dsId);
    idx++;
    params.push(tenantId);
    await db.query(
      `UPDATE data_sources SET ${sets.join(', ')} WHERE id = $${idx - 1} AND tenant_id = $${idx}`,
      params,
    );

    const newEnabled = isDiscoverySource(nextSourceType)
      ? false
      : Boolean(req.body.schedule_enabled ?? existing.schedule_enabled);
    const newCron = String(req.body.schedule_cron ?? existing.schedule_cron);

    try {
      if (newEnabled) {
        await enqueueDataSourceScheduleStartJob({
          dataSourceId: String(dsId),
          tenantId: String(tenantId),
          cronSchedule: newCron,
        });
      } else if (existing.schedule_enabled && !newEnabled) {
        await cancelDataSourceSchedule(String(dsId));
      }
    } catch { /* don't fail update */ }

    res.json({ success: true });
  } catch (err) { next(err); }
});

// ─── POST /api/datasources/:id/copy ───
router.post('/:id/copy', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const tenantId = req.user!.tenant_id;
    const source = await db.getOne<{
      name: string;
      description: string | null;
      entity_type: string;
      source_type: string;
      source_config: Record<string, unknown>;
      column_mapping: Record<string, unknown>;
      schedule_cron: string;
      import_mode: string;
      upsert_key: string | null;
    }>(
      `SELECT name, description, entity_type, source_type, source_config, column_mapping,
              schedule_cron, import_mode, upsert_key
       FROM data_sources WHERE id = $1 AND tenant_id = $2`,
      [req.params.id, tenantId],
    );
    if (!source) { res.status(404).json({ error: 'Data source not found' }); return; }

    const existingNames = await db.getMany<{ name: string }>(
      `SELECT name FROM data_sources WHERE tenant_id = $1`,
      [tenantId],
    );
    const taken = new Set(existingNames.map((row) => row.name.toLowerCase()));
    const baseName = `Copy of ${source.name}`.slice(0, 240);
    let copyName = baseName;
    let suffix = 2;
    while (taken.has(copyName.toLowerCase())) {
      copyName = `${baseName} (${suffix})`;
      suffix += 1;
    }

    const created = await db.getOne<{ id: string }>(
      `INSERT INTO data_sources (
        tenant_id, name, description, entity_type, source_type, source_config,
        column_mapping, schedule_cron, schedule_enabled, import_mode, upsert_key, created_by
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, false, $9, $10, $11)
      RETURNING id`,
      [
        tenantId,
        copyName,
        source.description,
        source.entity_type,
        source.source_type,
        JSON.stringify(source.source_config || {}),
        JSON.stringify(source.column_mapping || {}),
        source.schedule_cron || '0 2 * * *',
        source.import_mode || 'insert',
        source.upsert_key,
        req.user!.id,
      ],
    );

    res.status(201).json({ id: created!.id, name: copyName });
  } catch (err) { next(err); }
});

// ─── DELETE /api/datasources/:id ───
router.delete('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const tenantId = req.user!.tenant_id;
    try { await cancelDataSourceSchedule(String(req.params.id)); } catch { /* ignore */ }
    await db.query(
      `DELETE FROM data_sources WHERE id = $1 AND tenant_id = $2`,
      [req.params.id, tenantId],
    );
    res.json({ success: true });
  } catch (err) { next(err); }
});

// ─── POST /api/datasources/:id/run (manual trigger) ───
router.post('/:id/run', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const tenantId = req.user!.tenant_id;
    const ds = await db.getOne<{
      id: string;
      schedule_cron: string;
      source_type: string;
      source_config: SourceConfig;
      import_mode: string;
    }>(
      `SELECT id, schedule_cron, source_type, source_config, import_mode
       FROM data_sources WHERE id = $1 AND tenant_id = $2`,
      [req.params.id, tenantId],
    );
    if (!ds) { res.status(404).json({ error: 'Data source not found' }); return; }

    // Discovery connectors run engine-side, not Temporal fetch.
    if (isDiscoverySource(ds.source_type)) {
      let cfg = (ds.source_config || {}) as SourceConfig;
      cfg = await resolveCredentialForDataSourcePreview(cfg, tenantId, req.user!.id);
      const dryRun = req.body?.dry_run === true;
      await releaseRequestClientNow(req);
      const startedAt = new Date();
      const roles = req.user!.roles.join(',');
      try {
        const result = await runDiscoverySync({
          tenantId,
          userId: req.user!.id,
          roles,
          sourceType: ds.source_type,
          cfg,
          dryRun,
          createAssets: cfg.create_assets !== false,
          className: cfg.class_name || 'laptop',
          fullSync: ds.import_mode === 'full_sync',
        });
        await recordDiscoveryDataSourceRun({
          tenantId,
          userId: req.user!.id,
          roles,
          dataSourceId: ds.id,
          startedAt,
          result,
        });
        res.json(result);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        await recordDiscoveryDataSourceRun({
          tenantId,
          userId: req.user!.id,
          roles,
          dataSourceId: ds.id,
          startedAt,
          errorMessage: message,
        }).catch(() => undefined);
        throw err;
      }
      return;
    }

    const workflowId = await startDataSourceSync({
      dataSourceId: ds.id,
      tenantId,
      immediate: true,
    });
    res.json({ workflow_id: workflowId });
  } catch (err) { next(err); }
});

// ─── GET /api/datasources/:id/runs ───
router.get('/:id/runs', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const tenantId = req.user!.tenant_id;
    const rows = await db.getMany(
      `SELECT * FROM data_source_runs
       WHERE data_source_id = $1 AND tenant_id = $2
       ORDER BY started_at DESC
       LIMIT 50`,
      [req.params.id, tenantId],
    );
    res.json({ runs: rows });
  } catch (err) { next(err); }
});

export default router;
