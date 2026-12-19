/* SPDX-License-Identifier: AGPL-3.0-only */
import { log } from '@temporalio/activity';
import { withTenantContext } from '../db';

export async function getKnowledgeApprovalDecisions(
  articleId: string,
  tenantId: string,
): Promise<Array<{ step_order: number; status: 'approved' | 'rejected' }>> {
  return withTenantContext(tenantId, async (client) => {
    const rows = await client.query(
      `SELECT step_order, status
       FROM kb_article_approvals
       WHERE article_id = $1::uuid
         AND status IN ('approved', 'rejected')
       ORDER BY step_order`,
      [articleId],
    );
    return rows.rows.map((row) => ({
      step_order: Number(row.step_order),
      status: row.status as 'approved' | 'rejected',
    }));
  });
}

export async function setKnowledgeArticleStatus(
  articleId: string,
  tenantId: string,
  status: 'draft' | 'review' | 'published' | 'retired',
  note?: string,
): Promise<void> {
  log.info('Updating knowledge article status', { articleId, status });
  await withTenantContext(tenantId, async (client) => {
    let rootId: string | null = null;
    if (status === 'published') {
      const rootRes = await client.query(
        `SELECT COALESCE(root_article_id, id) AS root_id
         FROM knowledge_articles
         WHERE id = $1::uuid`,
        [articleId],
      );
      rootId = (rootRes.rows[0]?.root_id as string | undefined) || null;
    }

    const updated = await client.query(
      `UPDATE knowledge_articles
       SET status = $1::kb_status
       WHERE id = $2::uuid
         AND ($1::text <> 'published' OR status = 'review')
         AND ($1::text <> 'draft' OR status = 'review')
       RETURNING id`,
      [status, articleId],
    );
    if (updated.rows.length === 0) return;

    if (status === 'published' && rootId) {
      await client.query(
        `UPDATE knowledge_articles
         SET status = 'outdated'
         WHERE status = 'published'
           AND id <> $1::uuid
           AND (id = $2::uuid OR root_article_id = $2::uuid)`,
        [articleId, rootId],
      );
      await client.query(
        `UPDATE knowledge_gaps
         SET status = 'closed'
         WHERE article_id = $1::uuid AND status <> 'closed'`,
        [articleId],
      );
      await client.query(
        `INSERT INTO workflow_start_jobs (
           tenant_id, job_type, workflow_id, payload, status, attempt_count, max_attempts, next_attempt_at
         ) VALUES (
           $1::uuid, 'notification_dispatch_start', $2, $3::jsonb, 'pending', 0, 5, now()
         )`,
        [
          tenantId,
          `notification-dispatch-knowledge-${articleId}-knowledge.published-${Date.now()}`,
          JSON.stringify({
            entityType: 'knowledge',
            triggerKey: 'knowledge.published',
            entityId: articleId,
            actorUserId: null,
          }),
        ],
      );
    }

    if (note) {
      await client.query(
        `UPDATE knowledge_articles
         SET meta_data = COALESCE(meta_data, '{}'::jsonb) || jsonb_build_object('last_workflow_note', $1::text)
         WHERE id = $2::uuid`,
        [note, articleId],
      );
    }
  });
}
