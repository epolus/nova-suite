/* SPDX-License-Identifier: AGPL-3.0-only */
import type { PoolClient } from 'pg';
import type { Request } from 'express';
import { AppError } from '../middleware/errorHandler';
import { hasKnowledgeRole } from '../api/roles';

export const KNOWLEDGE_TEMPLATES: Record<string, string> = {
  standard: '',
  how_to: '## Introduction\n\n## Instructions\n\n1. \n',
  faq: '## Question\n\n## Answer\n\n',
  kcs: '## Issue\n\n## Environment\n\n## Cause\n\n## Resolution\n\n',
};

export const READABLE_SQL = `knowledge_article_readable(a.id, a.status, a.valid_to, a.knowledge_base_id)`;

export async function assertCanContribute(client: PoolClient, req: Request, knowledgeBaseId: string | null): Promise<void> {
  if (hasKnowledgeRole(req)) return;
  if (!knowledgeBaseId) throw new AppError(403, 'Insufficient permissions');
  const row = await client.query(`SELECT knowledge_can_contribute($1::uuid) AS ok`, [knowledgeBaseId]);
  if (!row.rows[0]?.ok) throw new AppError(403, 'Insufficient permissions');
}

export async function resolveKnowledgeBaseId(client: PoolClient, requested?: string | null): Promise<string> {
  if (requested) {
    const found = await client.query(
      `SELECT id FROM knowledge_bases WHERE id = $1 AND tenant_id = current_tenant_id()`,
      [requested],
    );
    if (found.rows.length === 0) throw new AppError(400, 'knowledge_base_id not found');
    return String(found.rows[0].id);
  }
  const row = await client.query(`SELECT ensure_default_knowledge_base() AS id`);
  return String(row.rows[0].id);
}

export async function publishArticleAndRetirePrevious(client: PoolClient, articleId: string): Promise<void> {
  const article = await client.query(
    `SELECT id, COALESCE(root_article_id, id) AS root_id
     FROM knowledge_articles
     WHERE id = $1 AND tenant_id = current_tenant_id()`,
    [articleId],
  );
  if (article.rows.length === 0) throw new AppError(404, 'Knowledge article not found');
  const rootId = article.rows[0].root_id;

  await client.query(
    `UPDATE knowledge_articles
     SET status = 'published'
     WHERE id = $1 AND tenant_id = current_tenant_id()`,
    [articleId],
  );

  await client.query(
    `UPDATE knowledge_articles
     SET status = 'outdated'
     WHERE tenant_id = current_tenant_id()
       AND status = 'published'
       AND id <> $1
       AND (id = $2 OR root_article_id = $2)`,
    [articleId, rootId],
  );

  await client.query(
    `UPDATE knowledge_gaps
     SET status = 'closed'
     WHERE article_id = $1 AND tenant_id = current_tenant_id() AND status <> 'closed'`,
    [articleId],
  );
}
