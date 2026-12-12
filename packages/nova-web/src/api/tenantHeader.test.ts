/* SPDX-License-Identifier: AGPL-3.0-only */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { request, setSessionUser } from './http';

describe('tenant switch header', () => {
  beforeEach(() => {
    localStorage.clear();
    setSessionUser('u1');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      statusText: '',
      json: async () => ({ ok: true }),
    }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends the selected tenant on subsequent API calls', async () => {
    localStorage.setItem('nova_act_as_tenant', 'a0000000-0000-0000-0000-000000000099');
    await request('/incidents');
    const init = vi.mocked(fetch).mock.calls[0]![1]!;
    const headers = init.headers as Headers;
    expect(headers.get('X-Act-As-Tenant')).toBe('a0000000-0000-0000-0000-000000000099');
  });
});
