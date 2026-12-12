/* SPDX-License-Identifier: AGPL-3.0-only */
import type { PoolClient } from 'pg';
import { describe, expect, it, vi } from 'vitest';
import { CLEAR_TENANT_CONTEXT_SQL, releaseTenantClient, setTenantContext } from './db';

function fakeClient(query: () => Promise<unknown>) {
  return { query: vi.fn(query), release: vi.fn() } as unknown as PoolClient & {
    query: ReturnType<typeof vi.fn>;
    release: ReturnType<typeof vi.fn>;
  };
}

describe('releaseTenantClient', () => {
  it('clears tenant context and returns the connection to the pool', async () => {
    const client = fakeClient(async () => ({ rows: [] }));
    await releaseTenantClient(client);
    expect(client.query).toHaveBeenCalledWith(CLEAR_TENANT_CONTEXT_SQL);
    expect(client.release).toHaveBeenCalledWith();
  });

  it('destroys the connection when the context cannot be cleared', async () => {
    const client = fakeClient(async () => { throw new Error('connection terminated'); });
    await releaseTenantClient(client);
    expect(client.release).toHaveBeenCalledTimes(1);
    expect(client.release.mock.calls[0][0]).toBeInstanceOf(Error);
  });
});

describe('setTenantContext', () => {
  it('strips reserved system role for interactive users and sets is_system_worker=false', async () => {
    const client = fakeClient(async () => ({ rows: [] }));
    await setTenantContext(
      client,
      'a0000000-0000-0000-0000-000000000001',
      '11111111-1111-4111-8111-111111111111',
      'user,system,admin',
      { isSystemWorker: false },
    );
    expect(client.query).toHaveBeenCalledTimes(1);
    const params = client.query.mock.calls[0][1] as string[];
    expect(params[2]).toBe('user,admin');
    expect(params[3]).toBe('false');
  });

  it('sets app.is_system_worker=true only when explicitly invoked as system worker', async () => {
    const client = fakeClient(async () => ({ rows: [] }));
    await setTenantContext(
      client,
      'a0000000-0000-0000-0000-000000000001',
      '00000000-0000-0000-0000-000000000000',
      'system',
      { isSystemWorker: true },
    );
    const params = client.query.mock.calls[0][1] as string[];
    expect(params[2]).toBe('system');
    expect(params[3]).toBe('true');
  });
});
