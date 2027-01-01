/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import { postgresSslConfig } from './postgres-ssl';

describe('postgresSslConfig', () => {
  it('returns undefined when TLS is disabled', () => {
    expect(postgresSslConfig('disable')).toBeUndefined();
  });

  it('encrypts without verifying the server certificate for require', () => {
    expect(postgresSslConfig('require')).toEqual({ rejectUnauthorized: false });
  });

  it('verifies the server certificate for verify-full', () => {
    expect(postgresSslConfig('verify-full')).toEqual({ rejectUnauthorized: true });
  });
});
