/* SPDX-License-Identifier: AGPL-3.0-only */
import { afterEach, describe, expect, it } from 'vitest';
import { temporalConnectConfig } from './temporal-connect';

const KEYS = [
  'TEMPORAL_ADDRESS',
  'TEMPORAL_TLS',
  'TEMPORAL_API_KEY',
  'TEMPORAL_TLS_CERT_PATH',
  'TEMPORAL_TLS_KEY_PATH',
  'TEMPORAL_TLS_CA_PATH',
] as const;

const original = Object.fromEntries(KEYS.map((key) => [key, process.env[key]]));

afterEach(() => {
  for (const key of KEYS) {
    if (original[key] === undefined) delete process.env[key];
    else process.env[key] = original[key];
  }
});

describe('temporalConnectConfig', () => {
  it('uses plaintext address-only options by default', () => {
    for (const key of KEYS) delete process.env[key];
    expect(temporalConnectConfig('temporal:7233')).toEqual({ address: 'temporal:7233' });
  });

  it('enables TLS and bearer metadata when an API key is set', () => {
    for (const key of KEYS) delete process.env[key];
    process.env.TEMPORAL_API_KEY = 'cloud-key';
    expect(temporalConnectConfig('ns.account.tmprl.cloud:7233')).toEqual({
      address: 'ns.account.tmprl.cloud:7233',
      tls: true,
      apiKey: 'cloud-key',
      metadata: { authorization: 'Bearer cloud-key' },
    });
  });
});
