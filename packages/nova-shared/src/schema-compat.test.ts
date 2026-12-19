/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import { checkSchemaCompatibility } from './node/db-checks';

function dbWith(version: string | null) {
  return {
    query: async () => ({ rows: version ? [{ version }] : [] }),
  };
}

describe('checkSchemaCompatibility', () => {
  it('accepts the expected version', async () => {
    const result = await checkSchemaCompatibility(dbWith('v00.01.57'), 'v00.01.57');
    expect(result.ok).toBe(true);
    expect(result.reason).toBe('match');
  });

  it('accepts a newer schema during a rolling upgrade', async () => {
    const result = await checkSchemaCompatibility(dbWith('v00.01.58'), 'v00.01.57');
    expect(result.ok).toBe(true);
    expect(result.reason).toBe('compatible');
  });

  it('accepts an older schema at or above the minimum version', async () => {
    const result = await checkSchemaCompatibility(dbWith('v00.01.53'), 'v00.01.57', undefined, 'v00.01.53');
    expect(result.ok).toBe(true);
  });

  it('rejects a schema older than the minimum version', async () => {
    const result = await checkSchemaCompatibility(dbWith('v00.01.52'), 'v00.01.57', undefined, 'v00.01.53');
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('older_than_expected');
  });
});
