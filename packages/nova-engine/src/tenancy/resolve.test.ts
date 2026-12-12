/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import { tenantSlugFromHost } from './resolve';

describe('tenantSlugFromHost', () => {
  it('reads the leftmost label of a multi-part host', () => {
    expect(tenantSlugFromHost('acme.nova.example.com')).toBe('acme');
    expect(tenantSlugFromHost('nova.example.com')).toBeNull();
  });

  it('ignores localhost, bare hosts, and www', () => {
    expect(tenantSlugFromHost('localhost:4000')).toBeNull();
    expect(tenantSlugFromHost('nova.example.com')).toBeNull();
    expect(tenantSlugFromHost('www.nova.example.com')).toBeNull();
  });
});
