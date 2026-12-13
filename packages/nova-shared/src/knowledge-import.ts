/* SPDX-License-Identifier: AGPL-3.0-only */

import { normalizeKnowledgeContent } from './html-to-markdown';

type QueryClient = {
  query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
};

const KB_STATUSES = new Set(['draft', 'review', 'published', 'retired']);

export async function writeKnowledgeArticle(
  client: QueryClient,
  data: Record<string, unknown>,
  options: { authorId?: string | null; mode: 'insert' | 'upsert'; upsertKey?: string | null },
): Promise<void> {
  const prepared = await prepareArticle(client, data);
  if (options.mode !== 'upsert') {
    await insertArticle(client, prepared, options.authorId ?? null);
    return;
  }

  const matchCol = options.upsertKey || 'external_id';
  if (matchCol !== 'external_id' && matchCol !== 'title') {
    throw new Error(`Invalid upsert key column name "${matchCol}" for entity "knowledge_articles"`);
  }

  const matchVal = matchCol === 'external_id' ? prepared.externalId : prepared.title;
  if (!matchVal) {
    await insertArticle(client, prepared, options.authorId ?? null);
    return;
  }

  const existing = matchCol === 'external_id'
    ? await client.query(
      `SELECT id, status, number, title, content, category_id, assignment_group_id,
              root_article_id, version_no, author_id, meta_data
       FROM knowledge_articles
       WHERE tenant_id = current_tenant_id()
         AND meta_data->>'external_id' = $1
         AND status <> 'retired'
       ORDER BY version_no DESC, updated_at DESC
       LIMIT 1`,
      [matchVal],
    )
    : await client.query(
      `SELECT id, status, number, title, content, category_id, assignment_group_id,
              root_article_id, version_no, author_id, meta_data
       FROM knowledge_articles
       WHERE tenant_id = current_tenant_id()
         AND lower(title) = lower($1)
         AND status <> 'retired'
       ORDER BY version_no DESC, updated_at DESC
       LIMIT 1`,
      [matchVal],
    );

  const current = existing.rows[0];
  if (!current) {
    await insertArticle(client, prepared, options.authorId ?? null);
    return;
  }

  if (current.status === 'published') {
    if (sameArticle(current, prepared)) return;
    await insertVersion(client, current, prepared, options.authorId ?? null);
    return;
  }

  await client.query(
    `UPDATE knowledge_articles
     SET title = $1,
         content = $2,
         category_id = $3,
         assignment_group_id = $4,
         status = $5,
         meta_data = $6,
         updated_at = now()
     WHERE id = $7 AND tenant_id = current_tenant_id()`,
    [
      prepared.title,
      prepared.content,
      prepared.categoryId,
      prepared.assignmentGroupId,
      prepared.status ?? current.status,
      JSON.stringify(prepared.meta),
      current.id,
    ],
  );
}

async function prepareArticle(client: QueryClient, data: Record<string, unknown>) {
  const title = String(data.title ?? '').trim();
  const content = normalizeKnowledgeContent(String(data.content ?? ''), data.content_format);
  if (!title) throw new Error('Title is required');
  if (!content) throw new Error('Content is required');

  const statusRaw = data.status === undefined || data.status === null || data.status === ''
    ? null
    : String(data.status).trim().toLowerCase();
  if (statusRaw && !KB_STATUSES.has(statusRaw)) {
    throw new Error(`Status must be one of: ${[...KB_STATUSES].join(', ')}`);
  }

  const externalId = data.external_id === undefined || data.external_id === null
    ? ''
    : String(data.external_id).trim();
  const format = String(data.content_format ?? 'auto').trim().toLowerCase() || 'auto';
  const meta: Record<string, unknown> = { imported: true, content_format: format };
  if (externalId) meta.external_id = externalId;

  return {
    title,
    content,
    categoryId: await resolveCategory(client, data.category),
    assignmentGroupId: await resolveAssignmentGroup(client, data.assignment_group),
    status: statusRaw,
    externalId,
    meta,
  };
}

async function resolveCategory(client: QueryClient, value: unknown): Promise<string | null> {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name) return null;
  const existing = await client.query(
    `SELECT id FROM knowledge_categories
     WHERE tenant_id = current_tenant_id() AND lower(name) = lower($1)
     ORDER BY parent_id NULLS FIRST, created_at
     LIMIT 1`,
    [name],
  );
  if (existing.rows[0]?.id) return String(existing.rows[0].id);

  const created = await client.query(
    `INSERT INTO knowledge_categories (tenant_id, name)
     VALUES (current_tenant_id(), $1)
     RETURNING id`,
    [name],
  );
  if (created.rows[0]?.id) return String(created.rows[0].id);

  const again = await client.query(
    `SELECT id FROM knowledge_categories
     WHERE tenant_id = current_tenant_id() AND lower(name) = lower($1)
     LIMIT 1`,
    [name],
  );
  return again.rows[0]?.id ? String(again.rows[0].id) : null;
}

async function resolveAssignmentGroup(client: QueryClient, value: unknown): Promise<string | null> {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name) return null;
  const found = await client.query(
    `SELECT id FROM assignment_groups
     WHERE tenant_id = current_tenant_id() AND lower(name) = lower($1)
     LIMIT 1`,
    [name],
  );
  return found.rows[0]?.id ? String(found.rows[0].id) : null;
}

async function insertArticle(
  client: QueryClient,
  prepared: Awaited<ReturnType<typeof prepareArticle>>,
  authorId: string | null,
): Promise<void> {
  const seq = await client.query(`SELECT nextval('kb_number_seq') AS n`);
  const number = `KB${String(seq.rows[0]?.n).padStart(7, '0')}`;
  await client.query(
    `INSERT INTO knowledge_articles
       (tenant_id, number, title, content, category_id, assignment_group_id, version_no, status, author_id, meta_data)
     VALUES (current_tenant_id(), $1, $2, $3, $4, $5, 1, $6, $7, $8)`,
    [
      number,
      prepared.title,
      prepared.content,
      prepared.categoryId,
      prepared.assignmentGroupId,
      prepared.status ?? 'draft',
      authorId,
      JSON.stringify(prepared.meta),
    ],
  );
}

async function insertVersion(
  client: QueryClient,
  current: Record<string, unknown>,
  prepared: Awaited<ReturnType<typeof prepareArticle>>,
  authorId: string | null,
): Promise<void> {
  const rootId = current.root_article_id || current.id;
  const ver = await client.query(
    `SELECT COALESCE(max(version_no), 1) AS max_version
     FROM knowledge_articles
     WHERE tenant_id = current_tenant_id()
       AND (id = $1 OR root_article_id = $1)`,
    [rootId],
  );
  const nextVersion = Number(ver.rows[0]?.max_version || 1) + 1;
  const baseNumber = String(current.number).replace(/-v\d+$/i, '');
  const newNumber = `${baseNumber}-v${nextVersion}`;
  const previousMeta = current.meta_data && typeof current.meta_data === 'object'
    ? current.meta_data as Record<string, unknown>
    : {};
  await client.query(
    `INSERT INTO knowledge_articles
       (tenant_id, number, title, content, category_id, assignment_group_id, root_article_id, previous_version_id, version_no, status, author_id, meta_data)
     VALUES (current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [
      newNumber,
      prepared.title,
      prepared.content,
      prepared.categoryId,
      prepared.assignmentGroupId,
      rootId,
      current.id,
      nextVersion,
      prepared.status ?? 'draft',
      authorId ?? current.author_id ?? null,
      JSON.stringify({ ...previousMeta, ...prepared.meta }),
    ],
  );
}

function sameArticle(
  current: Record<string, unknown>,
  prepared: Awaited<ReturnType<typeof prepareArticle>>,
): boolean {
  return String(current.title ?? '') === prepared.title
    && String(current.content ?? '') === prepared.content
    && String(current.category_id ?? '') === String(prepared.categoryId ?? '')
    && String(current.assignment_group_id ?? '') === String(prepared.assignmentGroupId ?? '');
}
