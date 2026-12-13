/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import { writeLocation } from './location-import';

describe('writeLocation', () => {
  it('inserts a location with resolved company and parent', async () => {
    const calls: { sql: string; params?: unknown[] }[] = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        calls.push({ sql, params });
        if (sql.includes('FROM companies')) return { rows: [{ id: 'co-1' }] };
        if (sql.includes('FROM locations') && sql.includes('SELECT')) return { rows: [{ id: 'loc-parent', code: 'HQ' }] };
        return { rows: [] };
      },
    };

    await writeLocation(client, {
      name: 'Zurich Office',
      code: 'ZRH',
      city: 'Zurich',
      company: 'Acme',
      parent_location: 'HQ',
    }, { mode: 'insert', source: 'import' });

    const insert = calls.find((call) => call.sql.includes('INSERT INTO locations'));
    expect(insert?.params?.[0]).toBe('Zurich Office');
    expect(insert?.params?.[1]).toBe('ZRH');
    expect(insert?.params?.[2]).toBe('import');
    expect(insert?.params?.[5]).toBe('Zurich');
    expect(insert?.params?.[8]).toBe('loc-parent');
    expect(insert?.params?.[9]).toBe('co-1');
  });

  it('updates an existing location when upserting by code', async () => {
    const calls: { sql: string; params?: unknown[] }[] = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        calls.push({ sql, params });
        if (sql.includes('FROM companies')) return { rows: [] };
        if (sql.includes('lower(code)')) return { rows: [{ id: 'loc-1' }] };
        return { rows: [] };
      },
    };

    await writeLocation(client, {
      name: 'Zurich Office',
      code: 'ZRH',
      city: 'Zurich',
    }, { mode: 'upsert', upsertKey: 'code', source: 'datasource' });

    const update = calls.find((call) => call.sql.includes('UPDATE locations'));
    expect(update?.params).toContain('Zurich Office');
    expect(update?.params).toContain('loc-1');
    expect(calls.some((call) => call.sql.includes('INSERT INTO locations'))).toBe(false);
  });
});
