/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import { discoveryConnectorFromConfig, isDiscoverySourceType } from './connector';
import { INTUNE_MOCK_DEVICES } from './intune';
import { JAMF_MOCK_DEVICES } from './jamf';

describe('isDiscoverySourceType', () => {
  it('recognizes first-party MDM connectors', () => {
    expect(isDiscoverySourceType('intune')).toBe(true);
    expect(isDiscoverySourceType('jamf')).toBe(true);
    expect(isDiscoverySourceType('csv_url')).toBe(false);
  });
});

describe('discoveryConnectorFromConfig', () => {
  it('returns Intune mock devices when credentials are absent', async () => {
    const previous = {
      tenant: process.env.INTUNE_TENANT_ID,
      client: process.env.INTUNE_CLIENT_ID,
      secret: process.env.INTUNE_CLIENT_SECRET,
    };
    delete process.env.INTUNE_TENANT_ID;
    delete process.env.INTUNE_CLIENT_ID;
    delete process.env.INTUNE_CLIENT_SECRET;
    try {
      const devices = await discoveryConnectorFromConfig('intune', {}).fetchDevices();
      expect(devices).toHaveLength(INTUNE_MOCK_DEVICES.length);
    } finally {
      process.env.INTUNE_TENANT_ID = previous.tenant;
      process.env.INTUNE_CLIENT_ID = previous.client;
      process.env.INTUNE_CLIENT_SECRET = previous.secret;
    }
  });

  it('returns Jamf mock devices when credentials are absent', async () => {
    const previousUrl = process.env.JAMF_URL;
    delete process.env.JAMF_URL;
    try {
      const devices = await discoveryConnectorFromConfig('jamf', {}).fetchDevices();
      expect(devices).toHaveLength(JAMF_MOCK_DEVICES.length);
    } finally {
      if (previousUrl === undefined) delete process.env.JAMF_URL;
      else process.env.JAMF_URL = previousUrl;
    }
  });
});
