/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it, vi } from 'vitest';
import type { PoolClient } from 'pg';
import { ensureRequestIncidentLink } from './record-links';

function mockClient(query: ReturnType<typeof vi.fn>): PoolClient {
  return { query } as unknown as PoolClient;
}

describe('ensureRequestIncidentLink', () => {
  it('inserts a related request-incident link when the pair is missing', async () => {
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });
    await ensureRequestIncidentLink(mockClient(query), 'req-1', 'inc-1', 'user-1');
    expect(query).toHaveBeenCalledTimes(2);
    expect(String(query.mock.calls[1][0])).toContain('INSERT INTO record_links');
    expect(query.mock.calls[1][1]).toEqual(['req-1', 'inc-1', 'user-1']);
  });

  it('skips insert when the pair already exists', async () => {
    const query = vi.fn().mockResolvedValueOnce({ rows: [{ id: 'link-1' }] });
    await ensureRequestIncidentLink(mockClient(query), 'req-1', 'inc-1');
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('ignores a unique-pair race', async () => {
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [] })
      .mockRejectedValueOnce({ code: '23505' });
    await expect(ensureRequestIncidentLink(mockClient(query), 'req-1', 'inc-1')).resolves.toBeUndefined();
  });
});
