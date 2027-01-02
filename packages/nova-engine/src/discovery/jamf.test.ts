/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it, vi } from 'vitest';
import {
  JAMF_MOCK_DEVICES,
  createJamfConnector,
  fetchJamfAccessToken,
  fetchJamfComputers,
  resolveJamfCredentials,
} from './jamf';

describe('resolveJamfCredentials', () => {
  it('returns null when the Jamf URL or credentials are incomplete', () => {
    const prev = {
      url: process.env.JAMF_URL,
      user: process.env.JAMF_USERNAME,
      pass: process.env.JAMF_PASSWORD,
      client: process.env.JAMF_CLIENT_ID,
      secret: process.env.JAMF_CLIENT_SECRET,
    };
    delete process.env.JAMF_URL;
    delete process.env.JAMF_USERNAME;
    delete process.env.JAMF_PASSWORD;
    delete process.env.JAMF_CLIENT_ID;
    delete process.env.JAMF_CLIENT_SECRET;
    expect(resolveJamfCredentials({ url: 'https://jamf.example.com', username: 'api' })).toBeNull();
    process.env.JAMF_URL = prev.url;
    process.env.JAMF_USERNAME = prev.user;
    process.env.JAMF_PASSWORD = prev.pass;
    process.env.JAMF_CLIENT_ID = prev.client;
    process.env.JAMF_CLIENT_SECRET = prev.secret;
  });

  it('accepts username and password', () => {
    expect(resolveJamfCredentials({
      url: 'https://jamf.example.com/',
      username: 'api',
      password: 'secret',
    })).toMatchObject({
      url: 'https://jamf.example.com',
      username: 'api',
      password: 'secret',
    });
  });

  it('strips repeated trailing slashes from the Jamf URL', () => {
    expect(resolveJamfCredentials({
      url: 'https://jamf.example.com///',
      username: 'api',
      password: 'secret',
    })).toMatchObject({
      url: 'https://jamf.example.com',
    });
  });
});

describe('createJamfConnector', () => {
  it('returns mock devices when credentials are missing', async () => {
    const prevUrl = process.env.JAMF_URL;
    delete process.env.JAMF_URL;
    try {
      const connector = createJamfConnector(null);
      const devices = await connector.fetchDevices();
      expect(devices).toHaveLength(JAMF_MOCK_DEVICES.length);
      expect(devices[0].externalId).toBe('mock-jamf-device-001');
    } finally {
      if (prevUrl === undefined) delete process.env.JAMF_URL;
      else process.env.JAMF_URL = prevUrl;
    }
  });

  it('returns mock devices when dryRun is true even with credentials', async () => {
    const fetchImpl = vi.fn();
    const connector = createJamfConnector({
      url: 'https://jamf.example.com',
      username: 'api',
      password: 'secret',
    }, fetchImpl);
    const devices = await connector.fetchDevices({ dryRun: true });
    expect(devices).toHaveLength(2);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('maps Jamf inventory rows after authenticating', async () => {
    const fetchImpl = vi.fn(async (input: string, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/token')) {
        expect(init?.method).toBe('POST');
        return new Response(JSON.stringify({ token: 'jamf-tok' }), { status: 200 });
      }
      if (url.includes('/api/v1/computers-inventory')) {
        expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer jamf-tok');
        return new Response(JSON.stringify({
          results: [{
            id: 42,
            udid: 'UDID-42',
            general: { name: 'Mac-42', assetTag: 'ASSET-42' },
            hardware: { serialNumber: 'C02ABC', make: 'Apple', model: 'MacBook Pro' },
            operatingSystem: { name: 'macOS', version: '15.1' },
          }],
        }), { status: 200 });
      }
      return new Response('not found', { status: 404 });
    });

    const token = await fetchJamfAccessToken({
      url: 'https://jamf.example.com',
      username: 'api',
      password: 'secret',
    }, fetchImpl);
    expect(token).toBe('jamf-tok');
    const devices = await fetchJamfComputers('https://jamf.example.com', token, fetchImpl);
    expect(devices).toEqual([
      expect.objectContaining({
        externalId: '42',
        externalIdSecondary: 'UDID-42',
        name: 'Mac-42',
        serialNumber: 'C02ABC',
        assetTag: 'ASSET-42',
      }),
    ]);
  });
});
