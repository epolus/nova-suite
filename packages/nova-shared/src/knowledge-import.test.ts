/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import { writeKnowledgeArticle } from './knowledge-import';

type Row = Record<string, unknown>;

function fakeClient(handlers: Array<(sql: string, params?: unknown[]) => Row[] | undefined>) {
  const calls: { sql: string; params?: unknown[] }[] = [];
  return {
    calls,
    query: async (sql: string, params?: unknown[]) => {
      calls.push({ sql, params });
      for (const handler of handlers) {
        const rows = handler(sql, params);
        if (rows) return { rows };
      }
      return { rows: [] };
    },
  };
}

describe('writeKnowledgeArticle', () => {
  it('inserts converted HTML as a draft and stores the external id', async () => {
    const client = fakeClient([
      (sql) => (sql.includes('knowledge_categories') && sql.includes('SELECT') ? [] : undefined),
      (sql) => (sql.includes('INSERT INTO knowledge_categories') ? [{ id: 'cat-1' }] : undefined),
      (sql) => (sql.includes('kb_number_seq') ? [{ n: 1001 }] : undefined),
      (sql) => (sql.includes('INSERT INTO knowledge_articles') ? [] : undefined),
    ]);

    await writeKnowledgeArticle(client, {
      title: 'VPN',
      content: '<h1>Reset</h1><p>Use <strong>SSO</strong>.</p>',
      content_format: 'html',
      category: 'Network',
      external_id: 'ext-1',
    }, { authorId: 'user-1', mode: 'insert' });

    const insert = client.calls.find((call) => call.sql.includes('INSERT INTO knowledge_articles'));
    expect(insert?.params?.[0]).toBe('KB0001001');
    expect(insert?.params?.[1]).toBe('VPN');
    expect(String(insert?.params?.[2])).toContain('# Reset');
    expect(String(insert?.params?.[2])).toContain('**SSO**');
    expect(insert?.params?.[3]).toBe('cat-1');
    expect(insert?.params?.[5]).toBe('draft');
    expect(insert?.params?.[6]).toBe('user-1');
    expect(String(insert?.params?.[7])).toContain('ext-1');
  });

  it('creates a draft version when the matched article is published', async () => {
    const client = fakeClient([
      (sql) => (sql.includes("meta_data->>'external_id'") ? [{
        id: 'art-1',
        status: 'published',
        number: 'KB0001001',
        title: 'VPN',
        content: 'Old',
        category_id: null,
        assignment_group_id: null,
        root_article_id: null,
        version_no: 1,
        author_id: 'user-1',
        meta_data: { external_id: 'ext-1' },
      }] : undefined),
      (sql) => (sql.includes('max(version_no)') ? [{ max_version: 1 }] : undefined),
      (sql) => (sql.includes('INSERT INTO knowledge_articles') ? [] : undefined),
    ]);

    await writeKnowledgeArticle(client, {
      title: 'VPN',
      content: 'New body',
      content_format: 'markdown',
      external_id: 'ext-1',
    }, { authorId: 'user-2', mode: 'upsert', upsertKey: 'external_id' });

    const insert = client.calls.find((call) => call.sql.includes('INSERT INTO knowledge_articles'));
    expect(insert?.sql).toContain('previous_version_id');
    expect(insert?.params?.[0]).toBe('KB0001001-v2');
    expect(insert?.params?.[2]).toBe('New body');
    expect(insert?.params?.[8]).toBe('draft');
    expect(client.calls.some((call) => call.sql.includes('UPDATE knowledge_articles'))).toBe(false);
  });

  it('updates a draft match instead of inserting', async () => {
    const client = fakeClient([
      (sql) => (sql.includes("meta_data->>'external_id'") ? [{
        id: 'art-2',
        status: 'draft',
        number: 'KB0001002',
        title: 'VPN',
        content: 'Old',
        category_id: null,
        assignment_group_id: null,
        root_article_id: null,
        version_no: 1,
        author_id: 'user-1',
        meta_data: { external_id: 'ext-2' },
      }] : undefined),
      (sql) => (sql.includes('UPDATE knowledge_articles') ? [] : undefined),
    ]);

    await writeKnowledgeArticle(client, {
      title: 'VPN updated',
      content: 'Draft body',
      external_id: 'ext-2',
    }, { mode: 'upsert' });

    const update = client.calls.find((call) => call.sql.includes('UPDATE knowledge_articles'));
    expect(update?.params?.[0]).toBe('VPN updated');
    expect(update?.params?.[1]).toBe('Draft body');
    expect(update?.params?.[4]).toBe('draft');
  });
});
