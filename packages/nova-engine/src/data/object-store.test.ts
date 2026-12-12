/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import { tenantObjectKey } from './object-store';

describe('tenantObjectKey', () => {
  it('prefixes attachment keys with the tenant id', () => {
    expect(tenantObjectKey('tenant-a', 'incident/id/file.txt')).toBe('tenant-a/incident/id/file.txt');
  });

  it('keeps keys that are already tenant-prefixed', () => {
    expect(tenantObjectKey('tenant-a', 'tenant-a/incident/id/file.txt')).toBe('tenant-a/incident/id/file.txt');
  });
});
