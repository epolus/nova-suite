/* SPDX-License-Identifier: AGPL-3.0-only */
import { fetchPublicHttp } from '@nova-suite/shared/node';
import type {
  DiscoveryConnector,
  DiscoveredDevice,
  FetchDevicesOptions,
} from './types';

export interface JamfCredentials {
  url: string;
  username?: string;
  password?: string;
  clientId?: string;
  clientSecret?: string;
}

/** Mock devices used when credentials are absent or dryRun is requested. */
export const JAMF_MOCK_DEVICES: DiscoveredDevice[] = [
  {
    externalId: 'mock-jamf-device-001',
    externalIdSecondary: 'MOCK-JAMF-UDID-001',
    name: 'JAMF-MOCK-MAC-01',
    displayName: 'Mock Jamf Mac 01',
    serialNumber: 'C02MOCK001',
    manufacturer: 'Apple',
    model: 'MacBook Pro Mock',
    operatingSystem: 'macOS',
    osVersion: '15.2',
    assetTag: 'JAMF-MOCK-001',
    statusHint: 'in_use',
  },
  {
    externalId: 'mock-jamf-device-002',
    externalIdSecondary: 'MOCK-JAMF-UDID-002',
    name: 'JAMF-MOCK-MAC-02',
    displayName: 'Mock Jamf Mac 02',
    serialNumber: 'C02MOCK002',
    manufacturer: 'Apple',
    model: 'MacBook Air Mock',
    operatingSystem: 'macOS',
    osVersion: '15.2',
    assetTag: 'JAMF-MOCK-002',
    statusHint: 'in_stock',
  },
];

function stripTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value.charCodeAt(end - 1) === 47) end -= 1;
  return value.slice(0, end);
}

export function resolveJamfCredentials(
  explicit?: Partial<JamfCredentials> | null,
): JamfCredentials | null {
  const url = stripTrailingSlashes((explicit?.url || process.env.JAMF_URL || '').trim());
  const username = (explicit?.username || process.env.JAMF_USERNAME || '').trim();
  const password = (explicit?.password || process.env.JAMF_PASSWORD || '').trim();
  const clientId = (explicit?.clientId || process.env.JAMF_CLIENT_ID || '').trim();
  const clientSecret = (explicit?.clientSecret || process.env.JAMF_CLIENT_SECRET || '').trim();
  if (!url) return null;
  if (username && password) {
    return { url, username, password, clientId: clientId || undefined, clientSecret: clientSecret || undefined };
  }
  if (clientId && clientSecret) return { url, clientId, clientSecret };
  return null;
}

interface JamfInventoryRow {
  id?: string | number;
  udid?: string | null;
  general?: {
    name?: string | null;
    assetTag?: string | null;
  } | null;
  hardware?: {
    serialNumber?: string | null;
    make?: string | null;
    model?: string | null;
  } | null;
  operatingSystem?: {
    name?: string | null;
    version?: string | null;
  } | null;
}

interface JamfInventoryPage {
  totalCount?: number;
  results?: JamfInventoryRow[];
}

function mapInventoryRow(row: JamfInventoryRow): DiscoveredDevice | null {
  if (row.id == null || row.id === '') return null;
  const externalId = String(row.id);
  const serial = row.hardware?.serialNumber || null;
  const name = (row.general?.name || serial || externalId).trim();
  return {
    externalId,
    externalIdSecondary: row.udid || null,
    name,
    displayName: row.general?.name || name,
    serialNumber: serial,
    manufacturer: row.hardware?.make || 'Apple',
    model: row.hardware?.model || null,
    operatingSystem: row.operatingSystem?.name || 'macOS',
    osVersion: row.operatingSystem?.version || null,
    assetTag: row.general?.assetTag || (serial ? `JAMF-${serial}` : `JAMF-${externalId}`),
    statusHint: 'in_use',
    raw: row as Record<string, unknown>,
  };
}

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export async function fetchJamfAccessToken(
  creds: JamfCredentials,
  fetchImpl: FetchLike = fetchPublicHttp,
): Promise<string> {
  if (creds.username && creds.password) {
    const basic = Buffer.from(`${creds.username}:${creds.password}`).toString('base64');
    const response = await fetchImpl(`${creds.url}/api/v1/auth/token`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basic}`,
        Accept: 'application/json',
      },
    });
    if (!response.ok) {
      const preview = (await response.text()).slice(0, 300);
      throw new Error(`Jamf token request failed: ${response.status} – ${preview}`);
    }
    const data = (await response.json()) as { token?: string };
    if (!data.token) throw new Error('Jamf token response missing token');
    return data.token;
  }

  const body = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: creds.clientId || '',
    client_secret: creds.clientSecret || '',
  });
  const response = await fetchImpl(`${creds.url}/api/oauth/token`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: body.toString(),
  });
  if (!response.ok) {
    const preview = (await response.text()).slice(0, 300);
    throw new Error(`Jamf OAuth token request failed: ${response.status} – ${preview}`);
  }
  const data = (await response.json()) as { access_token?: string };
  if (!data.access_token) throw new Error('Jamf OAuth response missing access_token');
  return data.access_token;
}

export async function fetchJamfComputers(
  baseUrl: string,
  accessToken: string,
  fetchImpl: FetchLike = fetchPublicHttp,
): Promise<DiscoveredDevice[]> {
  const devices: DiscoveredDevice[] = [];
  const pageSize = 100;
  let page = 0;
  const maxPages = 50;

  while (page < maxPages) {
    const url =
      `${baseUrl}/api/v1/computers-inventory`
      + `?section=GENERAL&section=HARDWARE&section=OPERATING_SYSTEM`
      + `&page=${page}&page-size=${pageSize}`;
    const response = await fetchImpl(url, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
      },
    });
    if (!response.ok) {
      const preview = (await response.text()).slice(0, 300);
      throw new Error(`Jamf inventory request failed: ${response.status} – ${preview}`);
    }
    const payload = (await response.json()) as JamfInventoryPage;
    const rows = payload.results || [];
    for (const row of rows) {
      const mapped = mapInventoryRow(row);
      if (mapped) devices.push(mapped);
    }
    if (rows.length < pageSize) break;
    page += 1;
  }

  return devices;
}

export function createJamfConnector(
  explicit?: Partial<JamfCredentials> | null,
  fetchImpl: FetchLike = fetchPublicHttp,
): DiscoveryConnector {
  const creds = resolveJamfCredentials(explicit);

  return {
    name: 'jamf',
    async fetchDevices(options: FetchDevicesOptions = {}): Promise<DiscoveredDevice[]> {
      const dryRun = options.dryRun === true || !creds;
      if (dryRun) {
        return JAMF_MOCK_DEVICES.map((d) => ({ ...d }));
      }
      const token = await fetchJamfAccessToken(creds, fetchImpl);
      return fetchJamfComputers(creds.url, token, fetchImpl);
    },
  };
}
