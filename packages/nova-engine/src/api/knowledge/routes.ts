/* SPDX-License-Identifier: AGPL-3.0-only */
import { Router, Request, Response, NextFunction } from 'express';
import { validateQuery } from '../../middleware/validate';
import {
  authenticate,
  getRequestClient,
  releaseTenantClient,
  setTenantRLS,
} from '../../middleware/auth';
import { AppError, NotFound } from '../../middleware/errorHandler';
import { rankedSuggestionsQuerySchema } from '../../domain/schemas';
import { signalKnowledgeApprovalDecision } from '../../temporal/workflows';
import {
  enqueueKnowledgeApprovalStartJob,
  enqueueNotificationDispatchStartJob,
} from '../../temporal/workflow-start-queue';
import { hasKnowledgeRole, isAdminRole, isFulfillerRole } from '../roles';
import {
  KNOWLEDGE_TEMPLATES,
  READABLE_SQL,
  assertCanContribute,
  publishArticleAndRetirePrevious,
  resolveKnowledgeBaseId,
} from '../../domain/knowledge-access';
import {
  copyKnowledgeArticleTranslations,
  localizeKnowledgeArticles,
  localizeKnowledgeCategories,
  localizeKnowledgeTitleRows,
  normalizeKnowledgeArticleTranslations,
  normalizeKnowledgeCategoryTranslations,
  replaceKnowledgeArticleTranslations,
  replaceKnowledgeCategoryTranslations,
  wantsKnowledgeTranslations,
} from './localization';

const router = Router();
router.use(authenticate, setTenantRLS, releaseTenantClient);

function canManageKnowledge(req: Request): boolean {
  return hasKnowledgeRole(req);
}

function isAdmin(req: Request): boolean {
  return isAdminRole(req);
}

const LATEST_SQL = `
  a.version_no = (
    SELECT MAX(v.version_no)
    FROM knowledge_articles v
    WHERE v.tenant_id = a.tenant_id
      AND COALESCE(v.root_article_id, v.id) = COALESCE(a.root_article_id, a.id)
      AND knowledge_article_readable(v.id, v.status, v.valid_to, v.knowledge_base_id)
  )`;

router.get('/bases', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    await client.query(`SELECT ensure_default_knowledge_base()`);
    const rows = await client.query(
      `SELECT kb.*, c.name AS audience_company_name,
              rg.name AS read_group_name, cg.name AS contribute_group_name,
              knowledge_can_contribute(kb.id) AS can_contribute
       FROM knowledge_bases kb
       LEFT JOIN companies c ON c.id = kb.audience_company_id
       LEFT JOIN assignment_groups rg ON rg.id = kb.read_group_id
       LEFT JOIN assignment_groups cg ON cg.id = kb.contribute_group_id
       WHERE kb.tenant_id = current_tenant_id()
         AND (knowledge_is_staff() OR knowledge_base_readable(kb.id) OR knowledge_can_contribute(kb.id))
       ORDER BY kb.name`,
    );
    res.json({ bases: rows.rows });
  } catch (err) {
    next(err);
  }
});

router.post('/bases', async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!canManageKnowledge(req)) throw new AppError(403, 'Insufficient permissions');
    const client = getRequestClient(req);
    const { name, description, audience_company_id, read_group_id, contribute_group_id, owner_id, is_active } = req.body || {};
    if (!name || !String(name).trim()) throw new AppError(400, 'name is required');
    const row = await client.query(
      `INSERT INTO knowledge_bases
         (tenant_id, name, description, audience_company_id, read_group_id, contribute_group_id, owner_id, is_active)
       VALUES (current_tenant_id(), $1, $2, $3, $4, $5, $6, COALESCE($7, true))
       RETURNING id`,
      [
        String(name).trim(),
        description || null,
        audience_company_id || null,
        read_group_id || null,
        contribute_group_id || null,
        owner_id || req.user!.id,
        is_active,
      ],
    );
    res.status(201).json({ id: row.rows[0].id });
  } catch (err) {
    next(err);
  }
});

router.patch('/bases/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!canManageKnowledge(req)) throw new AppError(403, 'Insufficient permissions');
    const client = getRequestClient(req);
    const fields = ['name', 'description', 'audience_company_id', 'read_group_id', 'contribute_group_id', 'owner_id', 'is_active'] as const;
    const sets: string[] = [];
    const vals: unknown[] = [];
    let i = 1;
    for (const field of fields) {
      if (req.body?.[field] !== undefined) {
        sets.push(`${field} = $${i++}`);
        vals.push(req.body[field] === '' ? null : req.body[field]);
      }
    }
    if (sets.length === 0) return void res.json({ success: true });
    vals.push(req.params.id);
    const updated = await client.query(
      `UPDATE knowledge_bases SET ${sets.join(', ')} WHERE id = $${i} AND tenant_id = current_tenant_id() RETURNING id`,
      vals,
    );
    if (updated.rows.length === 0) throw NotFound('Knowledge base not found');
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

router.get('/templates', async (_req: Request, res: Response) => {
  res.json({
    templates: Object.entries(KNOWLEDGE_TEMPLATES).map(([key, content]) => ({ key, content })),
  });
});

router.get('/categories', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const baseId = req.query.knowledge_base_id ? String(req.query.knowledge_base_id) : null;
    const rows = await client.query(
      `SELECT c.id, c.name, c.description, c.parent_id, p.name AS parent_name, c.is_active,
              c.knowledge_base_id, c.created_at, c.updated_at
       FROM knowledge_categories c
       LEFT JOIN knowledge_categories p ON p.id = c.parent_id
       WHERE c.tenant_id = current_tenant_id()
         AND ($1::uuid IS NULL OR c.knowledge_base_id = $1)
         AND (knowledge_is_staff() OR knowledge_base_readable(c.knowledge_base_id) OR knowledge_can_contribute(c.knowledge_base_id))
       ORDER BY COALESCE(p.name, c.name), CASE WHEN c.parent_id IS NULL THEN 0 ELSE 1 END, c.name`,
      [baseId],
    );
    const designer = (isAdmin(req) || canManageKnowledge(req)) && req.query.include_translations === 'true';
    res.json({ categories: await localizeKnowledgeCategories(req, client, rows.rows, designer) });
  } catch (err) {
    next(err);
  }
});

router.post('/categories', async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!isAdmin(req) && !canManageKnowledge(req)) throw new AppError(403, 'Only knowledge managers can manage categories');
    const client = getRequestClient(req);
    const { name, description, parent_id, is_active, knowledge_base_id, translations } = req.body || {};
    if (!name) throw new AppError(400, 'name is required');
    const baseId = await resolveKnowledgeBaseId(client, knowledge_base_id || null);
    const translationRows = normalizeKnowledgeCategoryTranslations(translations);
    if (parent_id) {
      const parent = await client.query(
        `SELECT id FROM knowledge_categories WHERE id = $1 AND tenant_id = current_tenant_id()`,
        [parent_id],
      );
      if (parent.rows.length === 0) throw new AppError(400, 'parent_id not found');
    }
    const row = await client.query(
      `INSERT INTO knowledge_categories (tenant_id, knowledge_base_id, name, description, parent_id, is_active)
       VALUES (current_tenant_id(), $1, $2, $3, $4, COALESCE($5, true))
       RETURNING id`,
      [baseId, name, description || null, parent_id || null, is_active],
    );
    if (translations !== undefined) {
      await replaceKnowledgeCategoryTranslations(client, row.rows[0].id, translationRows);
    }
    res.status(201).json({ id: row.rows[0].id });
  } catch (err) {
    next(err);
  }
});

router.patch('/categories/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!isAdmin(req) && !canManageKnowledge(req)) throw new AppError(403, 'Only knowledge managers can manage categories');
    const client = getRequestClient(req);
    const id = String(req.params.id);
    const { name, description, parent_id, is_active, knowledge_base_id, translations } = req.body || {};
    if (parent_id === id) throw new AppError(400, 'Category cannot be its own parent');
    const translationRows = translations !== undefined ? normalizeKnowledgeCategoryTranslations(translations) : null;
    const sets: string[] = [];
    const vals: unknown[] = [];
    let i = 1;
    if (name !== undefined) { sets.push(`name = $${i++}`); vals.push(name); }
    if (description !== undefined) { sets.push(`description = $${i++}`); vals.push(description || null); }
    if (parent_id !== undefined) { sets.push(`parent_id = $${i++}`); vals.push(parent_id || null); }
    if (is_active !== undefined) { sets.push(`is_active = $${i++}`); vals.push(is_active); }
    if (knowledge_base_id !== undefined) { sets.push(`knowledge_base_id = $${i++}`); vals.push(knowledge_base_id || null); }
    if (sets.length > 0) {
      vals.push(id);
      await client.query(
        `UPDATE knowledge_categories SET ${sets.join(', ')} WHERE id = $${i} AND tenant_id = current_tenant_id()`,
        vals,
      );
    }
    if (translationRows) {
      await replaceKnowledgeCategoryTranslations(client, id, translationRows);
    }
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

router.delete('/categories/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!isAdmin(req) && !canManageKnowledge(req)) throw new AppError(403, 'Only knowledge managers can manage categories');
    const client = getRequestClient(req);
    await client.query(
      `DELETE FROM knowledge_categories WHERE id = $1 AND tenant_id = current_tenant_id()`,
      [String(req.params.id)],
    );
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

router.get('/assignment-groups', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    if (!canManageKnowledge(req)) {
      const contributor = await client.query(
        `SELECT 1 FROM knowledge_bases kb
         WHERE kb.tenant_id = current_tenant_id() AND knowledge_can_contribute(kb.id)
         LIMIT 1`,
      );
      if (contributor.rows.length === 0) throw new AppError(403, 'Insufficient permissions');
    }
    const rows = await client.query(
      `SELECT id, name, is_active FROM assignment_groups WHERE tenant_id = current_tenant_id() ORDER BY name`,
    );
    res.json({ assignment_groups: rows.rows });
  } catch (err) {
    next(err);
  }
});

router.get('/workflows', async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!canManageKnowledge(req)) throw new AppError(403, 'Insufficient permissions');
    const client = getRequestClient(req);
    const rows = await client.query(
      `SELECT w.*, c.name AS category_name, kb.name AS knowledge_base_name
       FROM kb_approval_workflows w
       LEFT JOIN knowledge_categories c ON c.id = w.category_id
       LEFT JOIN knowledge_bases kb ON kb.id = w.knowledge_base_id
       WHERE w.tenant_id = current_tenant_id()
       ORDER BY w.sort_order, w.name`,
    );
    res.json({ workflows: rows.rows });
  } catch (err) {
    next(err);
  }
});

router.post('/workflows', async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!canManageKnowledge(req)) throw new AppError(403, 'Insufficient permissions');
    const client = getRequestClient(req);
    const { name, category_id, knowledge_base_id, steps, sort_order } = req.body || {};
    if (!name) throw new AppError(400, 'name is required');
    if (!Array.isArray(steps) || steps.length === 0) throw new AppError(400, 'steps is required');
    const normalizedSteps = (steps as Array<{ assignment_group_id?: unknown }>).map((s, idx) => ({
      step_order: idx + 1,
      assignment_group_id: s.assignment_group_id,
    }));
    const row = await client.query(
      `INSERT INTO kb_approval_workflows (tenant_id, knowledge_base_id, name, category_id, steps, sort_order)
       VALUES (current_tenant_id(), $1, $2, $3, $4, $5)
       RETURNING id`,
      [knowledge_base_id || null, name, category_id || null, JSON.stringify(normalizedSteps), sort_order ?? 100],
    );
    res.status(201).json({ id: row.rows[0].id });
  } catch (err) {
    next(err);
  }
});

router.patch('/workflows/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!canManageKnowledge(req)) throw new AppError(403, 'Insufficient permissions');
    const client = getRequestClient(req);
    const { name, category_id, knowledge_base_id, steps, is_active, sort_order } = req.body || {};
    const sets: string[] = [];
    const vals: unknown[] = [];
    let i = 1;
    if (name !== undefined) { sets.push(`name = $${i++}`); vals.push(name); }
    if (category_id !== undefined) { sets.push(`category_id = $${i++}`); vals.push(category_id || null); }
    if (knowledge_base_id !== undefined) { sets.push(`knowledge_base_id = $${i++}`); vals.push(knowledge_base_id || null); }
    if (steps !== undefined) {
      const normalizedSteps = Array.isArray(steps)
        ? (steps as Array<{ assignment_group_id?: unknown }>).map((s, idx) => ({
          step_order: idx + 1,
          assignment_group_id: s.assignment_group_id,
        }))
        : [];
      sets.push(`steps = $${i++}`);
      vals.push(JSON.stringify(normalizedSteps));
    }
    if (is_active !== undefined) { sets.push(`is_active = $${i++}`); vals.push(is_active); }
    if (sort_order !== undefined) { sets.push(`sort_order = $${i++}`); vals.push(sort_order); }
    if (sets.length === 0) return void res.json({ success: true });
    vals.push(req.params.id);
    await client.query(
      `UPDATE kb_approval_workflows SET ${sets.join(', ')} WHERE id = $${i} AND tenant_id = current_tenant_id()`,
      vals,
    );
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

router.delete('/workflows/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!canManageKnowledge(req)) throw new AppError(403, 'Insufficient permissions');
    const client = getRequestClient(req);
    await client.query(
      `DELETE FROM kb_approval_workflows WHERE id = $1 AND tenant_id = current_tenant_id()`,
      [req.params.id],
    );
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

async function recordSearch(client: ReturnType<typeof getRequestClient>, userId: string, query: string, count: number) {
  await client.query(
    `INSERT INTO knowledge_search_events (tenant_id, user_id, query, result_count)
     VALUES (current_tenant_id(), $1, $2, $3)`,
    [userId, query, count],
  );
  if (count === 0) {
    await client.query(
      `INSERT INTO knowledge_gaps (tenant_id, source, title, query, created_by, status)
       SELECT current_tenant_id(), 'search', $1, $1, $2, 'open'
       WHERE NOT EXISTS (
         SELECT 1 FROM knowledge_gaps
         WHERE tenant_id = current_tenant_id()
           AND source = 'search'
           AND status <> 'closed'
           AND lower(query) = lower($1)
       )`,
      [query, userId],
    );
  }
}

router.get('/articles', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const statusFilter = typeof req.query.status === 'string' ? req.query.status : '';
    const showHistorical = statusFilter === 'retired' || statusFilter === 'outdated';
    const conditions: string[] = [`a.tenant_id = current_tenant_id()`, READABLE_SQL];
    if (!showHistorical) conditions.push(LATEST_SQL);
    const params: unknown[] = [];
    let idx = 1;
    if (statusFilter) {
      conditions.push(`a.status = $${idx++}`);
      params.push(statusFilter);
    }
    if (req.query.knowledge_base_id) {
      conditions.push(`a.knowledge_base_id = $${idx++}`);
      params.push(req.query.knowledge_base_id);
    }
    if (req.query.featured === 'true') conditions.push(`a.is_featured = true`);
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    if (search) {
      conditions.push(`(
        a.number ILIKE $${idx}
        OR a.title ILIKE $${idx}
        OR a.search_vector @@ plainto_tsquery('simple', $${idx + 1})
        OR EXISTS (
          SELECT 1 FROM knowledge_article_translations kat
          WHERE kat.article_id = a.id
            AND (
              kat.title ILIKE $${idx}
              OR kat.search_vector @@ plainto_tsquery('simple', $${idx + 1})
            )
        )
      )`);
      params.push(`%${search}%`, search);
      idx += 2;
    }
    if (req.query.only_published === 'true') conditions.push(`a.status = 'published'`);
    const countConditions = [...conditions];
    const countParams = [...params];
    if (req.query.uncategorized === 'true') conditions.push(`a.category_id IS NULL`);
    if (req.query.category_id) {
      conditions.push(`(
        a.category_id = $${idx}
        OR a.category_id IN (
          WITH RECURSIVE tree AS (
            SELECT id FROM knowledge_categories WHERE parent_id = $${idx}
            UNION ALL
            SELECT c.id FROM knowledge_categories c JOIN tree t ON c.parent_id = t.id
          )
          SELECT id FROM tree
        )
      )`);
      params.push(req.query.category_id);
      idx++;
    }

    const sort = String(req.query.sort || (search ? 'relevance' : 'updated'));
    const orderSql = sort === 'views'
      ? 'a.view_count DESC, a.updated_at DESC'
      : sort === 'relevance' && search
        ? `ts_rank_cd(a.search_vector, plainto_tsquery('simple', $${idx})) DESC, a.updated_at DESC`
        : 'a.is_featured DESC, a.updated_at DESC';
    if (sort === 'relevance' && search) {
      params.push(search);
      idx++;
    }

    const limit = Math.min(Math.max(Number(req.query.limit ?? 50) || 50, 1), 100);
    const offset = Math.max(Number(req.query.offset ?? 0) || 0, 0);
    const where = `WHERE ${conditions.join(' AND ')}`;
    const listCountParams = search && sort === 'relevance' ? params.slice(0, -1) : params;
    const totalRes = await client.query(`SELECT count(*)::int AS total FROM knowledge_articles a ${where}`, listCountParams);
    const categoryCountRes = await client.query(
      `SELECT a.category_id, count(*)::int AS n
       FROM knowledge_articles a
       WHERE ${countConditions.join(' AND ')}
       GROUP BY a.category_id`,
      countParams,
    );
    const category_counts: Record<string, number> = {};
    let uncategorized_count = 0;
    for (const row of categoryCountRes.rows as Array<{ category_id: string | null; n: number }>) {
      if (!row.category_id) uncategorized_count = row.n;
      else category_counts[row.category_id] = row.n;
    }

    params.push(limit, offset);
    const rows = await client.query(
      `SELECT a.*, u.display_name AS author_name, c.name AS category_name, ag.name AS assignment_group_name,
              og.name AS owner_group_name, kb.name AS knowledge_base_name,
              COALESCE(p.pending_count, 0)::int AS pending_approval_count
       FROM knowledge_articles a
       LEFT JOIN users u ON u.id = a.author_id
       LEFT JOIN knowledge_categories c ON c.id = a.category_id
       LEFT JOIN assignment_groups ag ON ag.id = a.assignment_group_id
       LEFT JOIN assignment_groups og ON og.id = a.owner_group_id
       LEFT JOIN knowledge_bases kb ON kb.id = a.knowledge_base_id
       LEFT JOIN (
         SELECT article_id, count(*) AS pending_count
         FROM kb_article_approvals
         WHERE status = 'pending'
         GROUP BY article_id
       ) p ON p.article_id = a.id
       ${where}
       ORDER BY ${orderSql}
       LIMIT $${idx++} OFFSET $${idx}`,
      params,
    );
    if (search) await recordSearch(client, req.user!.id, search, totalRes.rows[0].total);
    res.json({
      articles: await localizeKnowledgeArticles(req, client, rows.rows, false),
      total: totalRes.rows[0].total,
      limit,
      offset,
      category_counts,
      uncategorized_count,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/articles/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const article = await client.query(
      `SELECT a.*, u.display_name AS author_name, c.name AS category_name, ag.name AS assignment_group_name,
              og.name AS owner_group_name, kb.name AS knowledge_base_name,
              knowledge_can_contribute(a.knowledge_base_id) AS can_contribute
       FROM knowledge_articles a
       LEFT JOIN users u ON u.id = a.author_id
       LEFT JOIN knowledge_categories c ON c.id = a.category_id
       LEFT JOIN assignment_groups ag ON ag.id = a.assignment_group_id
       LEFT JOIN assignment_groups og ON og.id = a.owner_group_id
       LEFT JOIN knowledge_bases kb ON kb.id = a.knowledge_base_id
       WHERE a.id = $1 AND a.tenant_id = current_tenant_id()
         AND knowledge_article_readable(a.id, a.status, a.valid_to, a.knowledge_base_id)`,
      [req.params.id],
    );
    if (article.rows.length === 0) throw NotFound('Knowledge article not found');

    await client.query(
      `UPDATE knowledge_articles SET view_count = view_count + 1 WHERE id = $1 AND tenant_id = current_tenant_id()`,
      [req.params.id],
    );

    const approvals = await client.query(
      `SELECT ap.*, ag.name AS assignment_group_name, u.display_name AS decided_by_name
       FROM kb_article_approvals ap
       JOIN assignment_groups ag ON ag.id = ap.assignment_group_id
       LEFT JOIN users u ON u.id = ap.decided_by
       WHERE ap.article_id = $1
       ORDER BY ap.step_order`,
      [req.params.id],
    );

    const rootId = article.rows[0].root_article_id || article.rows[0].id;
    const versions = await client.query(
      `SELECT id, number, status, version_no, updated_at
       FROM knowledge_articles a
       WHERE tenant_id = current_tenant_id()
         AND (id = $1 OR root_article_id = $1)
         AND knowledge_article_readable(a.id, a.status, a.valid_to, a.knowledge_base_id)
       ORDER BY version_no DESC, updated_at DESC`,
      [rootId],
    );

    const feedback = await client.query(
      `SELECT f.*, u.display_name AS user_name
       FROM kb_article_feedback f
       LEFT JOIN users u ON u.id = f.user_id
       WHERE f.article_id = $1 AND f.tenant_id = current_tenant_id()
         AND (f.kind = 'comment' OR f.user_id = $2 OR knowledge_can_contribute( $3::uuid) OR $4)
       ORDER BY f.created_at DESC
       LIMIT 50`,
      [req.params.id, req.user!.id, article.rows[0].knowledge_base_id, canManageKnowledge(req)],
    );

    const includeTranslations = await wantsKnowledgeTranslations(req, client, article.rows[0].knowledge_base_id);
    const [localized] = await localizeKnowledgeArticles(req, client, [article.rows[0]], includeTranslations);
    res.json({ ...localized, approvals: approvals.rows, versions: versions.rows, feedback: feedback.rows });
  } catch (err) {
    next(err);
  }
});

router.post('/articles', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const {
      title, content, category_id, assignment_group_id, owner_group_id,
      knowledge_base_id, valid_to, template_key, is_featured, meta_data, translations,
    } = req.body || {};
    const translationRows = normalizeKnowledgeArticleTranslations(translations);
    const baseId = await resolveKnowledgeBaseId(client, knowledge_base_id || null);
    await assertCanContribute(client, req, baseId);
    const template = typeof template_key === 'string' && KNOWLEDGE_TEMPLATES[template_key] !== undefined
      ? template_key
      : 'standard';
    const body = content || KNOWLEDGE_TEMPLATES[template] || '';
    if (!title || !body) throw new AppError(400, 'title and content are required');
    const seq = await client.query(`SELECT nextval('kb_number_seq') AS n`);
    const number = `KB${String(seq.rows[0].n).padStart(7, '0')}`;
    const row = await client.query(
      `INSERT INTO knowledge_articles
         (tenant_id, knowledge_base_id, number, title, content, category_id, assignment_group_id, owner_group_id,
          valid_to, template_key, is_featured, version_no, status, author_id, meta_data)
       VALUES (current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, COALESCE($10, false), 1, 'draft', $11, $12)
       RETURNING id`,
      [
        baseId, number, title, body, category_id || null, assignment_group_id || null, owner_group_id || null,
        valid_to || null, template, is_featured, req.user!.id, JSON.stringify(meta_data || {}),
      ],
    );
    if (translations !== undefined) {
      await replaceKnowledgeArticleTranslations(client, row.rows[0].id, translationRows);
    }
    res.status(201).json({ id: row.rows[0].id });
  } catch (err) {
    next(err);
  }
});

router.patch('/articles/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const existing = await client.query(
      `SELECT id, author_id, status, knowledge_base_id FROM knowledge_articles
       WHERE id = $1 AND tenant_id = current_tenant_id()`,
      [req.params.id],
    );
    if (existing.rows.length === 0) throw NotFound('Knowledge article not found');
    const article = existing.rows[0];
    await assertCanContribute(client, req, article.knowledge_base_id);

    const keys = Object.keys(req.body || {});
    const translationRows = req.body?.translations !== undefined
      ? normalizeKnowledgeArticleTranslations(req.body.translations)
      : null;
    if (article.status === 'published') {
      const retireOnly = keys.length === 1 && keys[0] === 'status' && req.body.status === 'retired';
      const featureOnly = keys.every((k) => k === 'is_featured' || k === 'valid_to' || k === 'translations');
      if (!retireOnly && !featureOnly) {
        throw new AppError(400, 'Published articles are read-only. Create a new version to edit content.');
      }
    } else if (article.status === 'review' || article.status === 'retired' || article.status === 'outdated') {
      throw new AppError(400, 'This article cannot be edited in its current state');
    }

    if (req.body?.status !== undefined && !(article.status === 'published' && req.body.status === 'retired')) {
      throw new AppError(400, 'Use submit, recall, retire, or republish to change article state');
    }

    const fields = ['title', 'content', 'category_id', 'assignment_group_id', 'owner_group_id', 'valid_to', 'template_key', 'is_featured', 'meta_data', 'knowledge_base_id'] as const;
    const sets: string[] = [];
    const vals: unknown[] = [];
    let i = 1;
    if (article.status === 'published' && req.body?.status === 'retired') {
      await client.query(
        `UPDATE knowledge_articles SET status = 'retired' WHERE id = $1 AND tenant_id = current_tenant_id()`,
        [req.params.id],
      );
      return void res.json({ success: true });
    }
    for (const field of fields) {
      if (req.body?.[field] !== undefined && article.status !== 'published') {
        sets.push(`${field} = $${i++}`);
        vals.push(field === 'meta_data' ? JSON.stringify(req.body[field] || {}) : (req.body[field] === '' ? null : req.body[field]));
      } else if (article.status === 'published' && (field === 'is_featured' || field === 'valid_to') && req.body?.[field] !== undefined) {
        sets.push(`${field} = $${i++}`);
        vals.push(req.body[field] === '' ? null : req.body[field]);
      }
    }
    if (sets.length > 0) {
      vals.push(req.params.id);
      await client.query(
        `UPDATE knowledge_articles SET ${sets.join(', ')} WHERE id = $${i} AND tenant_id = current_tenant_id()`,
        vals,
      );
    }
    if (translationRows && (article.status === 'draft' || article.status === 'published')) {
      await replaceKnowledgeArticleTranslations(client, String(req.params.id), translationRows);
    }
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

router.post('/articles/:id/retire', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const existing = await client.query(
      `SELECT knowledge_base_id, status FROM knowledge_articles WHERE id = $1 AND tenant_id = current_tenant_id()`,
      [req.params.id],
    );
    if (existing.rows.length === 0) throw NotFound('Knowledge article not found');
    await assertCanContribute(client, req, existing.rows[0].knowledge_base_id);
    if (existing.rows[0].status !== 'published') throw new AppError(400, 'Only published articles can be retired');
    await client.query(
      `UPDATE knowledge_articles SET status = 'retired' WHERE id = $1 AND tenant_id = current_tenant_id()`,
      [req.params.id],
    );
    res.json({ success: true, status: 'retired' });
  } catch (err) {
    next(err);
  }
});

router.post('/articles/:id/republish', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const existing = await client.query(
      `SELECT knowledge_base_id, status FROM knowledge_articles WHERE id = $1 AND tenant_id = current_tenant_id()`,
      [req.params.id],
    );
    if (existing.rows.length === 0) throw NotFound('Knowledge article not found');
    await assertCanContribute(client, req, existing.rows[0].knowledge_base_id);
    if (existing.rows[0].status !== 'retired') throw new AppError(400, 'Only retired articles can be republished');
    await publishArticleAndRetirePrevious(client, String(req.params.id));
    enqueueNotificationDispatchStartJob({
      tenantId: req.user!.tenant_id,
      entityType: 'knowledge',
      triggerKey: 'knowledge.published',
      entityId: String(req.params.id),
      actorUserId: req.user!.id,
    }).catch(() => {});
    res.json({ success: true, status: 'published' });
  } catch (err) {
    next(err);
  }
});

router.post('/articles/:id/recall', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const existing = await client.query(
      `SELECT knowledge_base_id, status, author_id FROM knowledge_articles WHERE id = $1 AND tenant_id = current_tenant_id()`,
      [req.params.id],
    );
    if (existing.rows.length === 0) throw NotFound('Knowledge article not found');
    await assertCanContribute(client, req, existing.rows[0].knowledge_base_id);
    if (existing.rows[0].status !== 'review') throw new AppError(400, 'Only articles in review can be recalled');
    await client.query(`DELETE FROM kb_article_approvals WHERE article_id = $1`, [req.params.id]);
    await client.query(
      `UPDATE knowledge_articles SET status = 'draft' WHERE id = $1 AND tenant_id = current_tenant_id()`,
      [req.params.id],
    );
    res.json({ success: true, status: 'draft' });
  } catch (err) {
    next(err);
  }
});

router.post('/articles/:id/new-version', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const srcRes = await client.query(
      `SELECT * FROM knowledge_articles WHERE id = $1 AND tenant_id = current_tenant_id()`,
      [req.params.id],
    );
    if (srcRes.rows.length === 0) throw NotFound('Knowledge article not found');
    const src = srcRes.rows[0];
    await assertCanContribute(client, req, src.knowledge_base_id);
    if (src.status !== 'published' && src.status !== 'outdated') {
      throw new AppError(400, 'Only published or outdated articles can be versioned');
    }
    const open = await client.query(
      `SELECT id FROM knowledge_articles
       WHERE tenant_id = current_tenant_id()
         AND status IN ('draft', 'review')
         AND (id = $1 OR root_article_id = $1 OR root_article_id = $2 OR id = $2)
       LIMIT 1`,
      [src.root_article_id || src.id, src.id],
    );
    if (open.rows.length > 0) throw new AppError(409, 'A draft or review version already exists');

    const rootId = src.root_article_id || src.id;
    const ver = await client.query(
      `SELECT COALESCE(max(version_no), 1) AS max_version
       FROM knowledge_articles
       WHERE tenant_id = current_tenant_id() AND (id = $1 OR root_article_id = $1)`,
      [rootId],
    );
    const nextVersion = Number(ver.rows[0]?.max_version || 1) + 1;
    const baseNumber = String(src.number).replace(/-v\d+$/i, '');
    const created = await client.query(
      `INSERT INTO knowledge_articles
         (tenant_id, knowledge_base_id, number, title, content, category_id, assignment_group_id, owner_group_id,
          valid_to, template_key, root_article_id, previous_version_id, version_no, status, author_id, meta_data)
       VALUES (current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'draft', $13, $14)
       RETURNING id`,
      [
        src.knowledge_base_id, `${baseNumber}-v${nextVersion}`, src.title, src.content, src.category_id || null,
        src.assignment_group_id || null, src.owner_group_id || null, src.valid_to || null, src.template_key || null,
        rootId, src.id, nextVersion, req.user!.id, src.meta_data || {},
      ],
    );
    await copyKnowledgeArticleTranslations(client, src.id, created.rows[0].id);
    res.status(201).json({ id: created.rows[0].id });
  } catch (err) {
    next(err);
  }
});

router.post('/articles/:id/submit', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const articleResult = await client.query(
      `SELECT id, category_id, knowledge_base_id, status FROM knowledge_articles
       WHERE id = $1 AND tenant_id = current_tenant_id()`,
      [req.params.id],
    );
    if (articleResult.rows.length === 0) throw NotFound('Knowledge article not found');
    const article = articleResult.rows[0];
    await assertCanContribute(client, req, article.knowledge_base_id);
    if (article.status === 'published') return void res.json({ success: true, message: 'Already published' });
    if (article.status !== 'draft') throw new AppError(400, 'Only draft articles can be submitted');

    const wf = await client.query(
      `SELECT id, steps
       FROM kb_approval_workflows
       WHERE tenant_id = current_tenant_id()
         AND is_active = true
         AND (knowledge_base_id IS NULL OR knowledge_base_id = $2)
         AND (category_id = $1 OR category_id IS NULL)
       ORDER BY CASE WHEN knowledge_base_id = $2 THEN 0 ELSE 1 END,
                CASE WHEN category_id = $1 THEN 0 ELSE 1 END,
                sort_order, name
       LIMIT 1`,
      [article.category_id || null, article.knowledge_base_id],
    );

    await client.query(`DELETE FROM kb_article_approvals WHERE article_id = $1`, [req.params.id]);

    const steps = wf.rows.length > 0 && Array.isArray(wf.rows[0].steps) ? wf.rows[0].steps : [];
    if (steps.length === 0) {
      await publishArticleAndRetirePrevious(client, String(req.params.id));
      enqueueNotificationDispatchStartJob({
        tenantId: req.user!.tenant_id,
        entityType: 'knowledge',
        triggerKey: 'knowledge.published',
        entityId: String(req.params.id),
        actorUserId: req.user!.id,
      }).catch(() => {});
      return void res.json({ success: true, status: 'published' });
    }

    await client.query(
      `UPDATE knowledge_articles SET status = 'review' WHERE id = $1 AND tenant_id = current_tenant_id()`,
      [req.params.id],
    );
    for (const step of steps) {
      await client.query(
        `INSERT INTO kb_article_approvals (article_id, tenant_id, step_order, assignment_group_id, status)
         VALUES ($1, current_tenant_id(), $2, $3, 'pending')`,
        [req.params.id, step.step_order, step.assignment_group_id],
      );
    }
    await enqueueKnowledgeApprovalStartJob({
      articleId: String(req.params.id),
      tenantId: req.user!.tenant_id,
      steps: (steps as Array<{ step_order?: unknown; assignment_group_id?: unknown }>).map((s) => ({
        step_order: Number(s.step_order),
        assignment_group_id: String(s.assignment_group_id),
      })),
    });
    enqueueNotificationDispatchStartJob({
      tenantId: req.user!.tenant_id,
      entityType: 'knowledge',
      triggerKey: 'knowledge.submitted_for_review',
      entityId: String(req.params.id),
      actorUserId: req.user!.id,
    }).catch(() => {});
    res.json({ success: true, status: 'review' });
  } catch (err) {
    next(err);
  }
});

router.post('/articles/:id/approvals/:approvalId/decision', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const { decision, notes } = req.body || {};
    const normalizedDecision = decision === 'approved' || decision === 'rejected' ? decision : null;
    if (!normalizedDecision) throw new AppError(400, 'decision must be approved or rejected');

    const approval = await client.query(
      `SELECT ap.*, a.status AS article_status
       FROM kb_article_approvals ap
       JOIN knowledge_articles a ON a.id = ap.article_id
       WHERE ap.id = $1 AND ap.article_id = $2 AND ap.tenant_id = current_tenant_id()`,
      [req.params.approvalId, req.params.id],
    );
    if (approval.rows.length === 0) throw NotFound('Approval step not found');
    const row = approval.rows[0];
    if (row.article_status !== 'review') throw new AppError(400, 'Article is not in review');
    if (row.status !== 'pending') throw new AppError(400, 'Approval already decided');

    const current = await client.query(
      `SELECT MIN(step_order) AS step_order FROM kb_article_approvals
       WHERE article_id = $1 AND status = 'pending'`,
      [req.params.id],
    );
    if (Number(current.rows[0]?.step_order) !== Number(row.step_order)) {
      throw new AppError(400, 'Earlier approval steps are still pending');
    }

    const member = await client.query(
      `SELECT 1 FROM assignment_group_members WHERE group_id = $1 AND user_id = $2 LIMIT 1`,
      [row.assignment_group_id, req.user!.id],
    );
    if (!isAdminRole(req) && member.rows.length === 0) throw new AppError(403, 'Only assigned group members can approve');

    await client.query(
      `UPDATE kb_article_approvals
       SET status = $1, decided_by = $2, decided_at = now(), notes = $3
       WHERE id = $4`,
      [normalizedDecision, req.user!.id, notes || null, row.id],
    );
    await signalKnowledgeApprovalDecision(String(req.params.id), Number(row.step_order), normalizedDecision);
    if (normalizedDecision === 'rejected') {
      enqueueNotificationDispatchStartJob({
        tenantId: req.user!.tenant_id,
        entityType: 'knowledge',
        triggerKey: 'knowledge.rejected',
        entityId: String(req.params.id),
        actorUserId: req.user!.id,
      }).catch(() => {});
    }
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

router.post('/articles/:id/feedback', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const kind = req.body?.kind === 'flag' ? 'flag' : 'comment';
    const body = String(req.body?.body || '').trim();
    if (!body) throw new AppError(400, 'body is required');
    const article = await client.query(
      `SELECT id FROM knowledge_articles a
       WHERE a.id = $1 AND knowledge_article_readable(a.id, a.status, a.valid_to, a.knowledge_base_id)`,
      [req.params.id],
    );
    if (article.rows.length === 0) throw NotFound('Knowledge article not found');
    const row = await client.query(
      `INSERT INTO kb_article_feedback (tenant_id, article_id, user_id, kind, body)
       VALUES (current_tenant_id(), $1, $2, $3, $4)
       RETURNING id`,
      [req.params.id, req.user!.id, kind, body],
    );
    res.status(201).json({ id: row.rows[0].id });
  } catch (err) {
    next(err);
  }
});

router.get('/feedback', async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!canManageKnowledge(req)) throw new AppError(403, 'Insufficient permissions');
    const client = getRequestClient(req);
    const rows = await client.query(
      `SELECT f.*, a.number, a.title, u.display_name AS user_name
       FROM kb_article_feedback f
       JOIN knowledge_articles a ON a.id = f.article_id
       LEFT JOIN users u ON u.id = f.user_id
       WHERE f.tenant_id = current_tenant_id()
         AND ($1::text IS NULL OR f.status = $1)
       ORDER BY f.created_at DESC
       LIMIT 100`,
      [req.query.status ? String(req.query.status) : 'open'],
    );
    res.json({ feedback: rows.rows });
  } catch (err) {
    next(err);
  }
});

router.post('/feedback/:id/resolve', async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!canManageKnowledge(req)) throw new AppError(403, 'Insufficient permissions');
    const client = getRequestClient(req);
    await client.query(
      `UPDATE kb_article_feedback
       SET status = 'resolved', resolved_at = now(), resolved_by = $2
       WHERE id = $1 AND tenant_id = current_tenant_id()`,
      [req.params.id, req.user!.id],
    );
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

router.get('/gaps', async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!canManageKnowledge(req) && !isFulfillerRole(req)) throw new AppError(403, 'Insufficient permissions');
    const client = getRequestClient(req);
    const rows = await client.query(
      `SELECT g.*, i.number AS incident_number, a.number AS article_number
       FROM knowledge_gaps g
       LEFT JOIN incidents i ON i.id = g.incident_id
       LEFT JOIN knowledge_articles a ON a.id = g.article_id
       WHERE g.tenant_id = current_tenant_id()
         AND ($1::text IS NULL OR g.status = $1)
       ORDER BY g.updated_at DESC
       LIMIT 100`,
      [req.query.status ? String(req.query.status) : null],
    );
    res.json({ gaps: rows.rows });
  } catch (err) {
    next(err);
  }
});

router.post('/gaps', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const title = String(req.body?.title || '').trim();
    if (!title) throw new AppError(400, 'title is required');
    const source = req.body?.source === 'incident' ? 'incident' : 'manual';
    const row = await client.query(
      `INSERT INTO knowledge_gaps (tenant_id, source, title, description, incident_id, created_by)
       VALUES (current_tenant_id(), $1, $2, $3, $4, $5)
       RETURNING id`,
      [source, title, req.body?.description || null, req.body?.incident_id || null, req.user!.id],
    );
    res.status(201).json({ id: row.rows[0].id });
  } catch (err) {
    next(err);
  }
});

router.patch('/gaps/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!canManageKnowledge(req)) throw new AppError(403, 'Insufficient permissions');
    const client = getRequestClient(req);
    const { status, article_id, assigned_to } = req.body || {};
    await client.query(
      `UPDATE knowledge_gaps
       SET status = COALESCE($2, status),
           article_id = COALESCE($3, article_id),
           assigned_to = COALESCE($4, assigned_to)
       WHERE id = $1 AND tenant_id = current_tenant_id()`,
      [req.params.id, status || null, article_id || null, assigned_to || null],
    );
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

router.post('/gaps/:id/article', async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!canManageKnowledge(req)) throw new AppError(403, 'Insufficient permissions');
    const client = getRequestClient(req);
    const gap = await client.query(
      `SELECT * FROM knowledge_gaps WHERE id = $1 AND tenant_id = current_tenant_id()`,
      [req.params.id],
    );
    if (gap.rows.length === 0) throw NotFound('Knowledge gap not found');
    const baseId = await resolveKnowledgeBaseId(client, null);
    const seq = await client.query(`SELECT nextval('kb_number_seq') AS n`);
    const number = `KB${String(seq.rows[0].n).padStart(7, '0')}`;
    const content = `## Issue\n\n${gap.rows[0].description || gap.rows[0].title}\n\n## Resolution\n\n`;
    const created = await client.query(
      `INSERT INTO knowledge_articles
         (tenant_id, knowledge_base_id, number, title, content, template_key, version_no, status, author_id)
       VALUES (current_tenant_id(), $1, $2, $3, $4, 'kcs', 1, 'draft', $5)
       RETURNING id`,
      [baseId, number, gap.rows[0].title, content, req.user!.id],
    );
    await client.query(
      `UPDATE knowledge_gaps SET article_id = $2, status = 'in_progress' WHERE id = $1`,
      [req.params.id, created.rows[0].id],
    );
    res.status(201).json({ id: created.rows[0].id });
  } catch (err) {
    next(err);
  }
});

router.get('/usage', async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!canManageKnowledge(req)) throw new AppError(403, 'Insufficient permissions');
    const client = getRequestClient(req);
    const [counts, views, ratings, gaps, searches] = await Promise.all([
      client.query(
        `SELECT status::text AS status, count(*)::int AS count
         FROM knowledge_articles
         WHERE tenant_id = current_tenant_id() AND is_active
         GROUP BY status`,
      ),
      client.query(
        `SELECT COALESCE(sum(view_count), 0)::int AS views,
                count(*) FILTER (WHERE status = 'published' AND view_count = 0)::int AS unviewed
         FROM knowledge_articles
         WHERE tenant_id = current_tenant_id()`,
      ),
      client.query(
        `SELECT count(*) FILTER (WHERE rating = 1)::int AS helpful,
                count(*) FILTER (WHERE rating = -1)::int AS not_helpful
         FROM kb_article_ratings WHERE tenant_id = current_tenant_id()`,
      ),
      client.query(
        `SELECT count(*)::int AS open_gaps FROM knowledge_gaps
         WHERE tenant_id = current_tenant_id() AND status <> 'closed'`,
      ),
      client.query(
        `SELECT count(*)::int AS searches,
                count(*) FILTER (WHERE result_count = 0)::int AS empty_searches
         FROM knowledge_search_events
         WHERE tenant_id = current_tenant_id() AND created_at > now() - interval '30 days'`,
      ),
    ]);
    res.json({
      by_status: counts.rows,
      views: views.rows[0].views,
      unviewed_published: views.rows[0].unviewed,
      helpful: ratings.rows[0].helpful,
      not_helpful: ratings.rows[0].not_helpful,
      open_gaps: gaps.rows[0].open_gaps,
      searches_30d: searches.rows[0].searches,
      empty_searches_30d: searches.rows[0].empty_searches,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/runbooks', async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!canManageKnowledge(req) && !isFulfillerRole(req)) throw new AppError(403, 'Insufficient permissions');
    const client = getRequestClient(req);
    const rows = await client.query(
      `SELECT srl.*, s.name AS service_name, ka.number AS article_number, ka.title AS article_title
       FROM service_runbook_links srl
       JOIN services s ON s.id = srl.service_id
       JOIN knowledge_articles ka ON ka.id = srl.kb_article_id
       WHERE srl.tenant_id = current_tenant_id()
       ORDER BY s.name, srl.sort_order`,
    );
    res.json({ runbooks: await localizeKnowledgeTitleRows(req, client, rows.rows, 'kb_article_id', 'article_title') });
  } catch (err) {
    next(err);
  }
});

router.post('/runbooks', async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!canManageKnowledge(req)) throw new AppError(403, 'Insufficient permissions');
    const client = getRequestClient(req);
    const { service_id, kb_article_id, sort_order } = req.body || {};
    if (!service_id || !kb_article_id) throw new AppError(400, 'service_id and kb_article_id are required');
    const row = await client.query(
      `INSERT INTO service_runbook_links (tenant_id, service_id, kb_article_id, sort_order)
       VALUES (current_tenant_id(), $1, $2, COALESCE($3, 100))
       ON CONFLICT (tenant_id, service_id, kb_article_id) DO UPDATE SET sort_order = EXCLUDED.sort_order
       RETURNING id`,
      [service_id, kb_article_id, sort_order ?? 100],
    );
    res.status(201).json({ id: row.rows[0].id });
  } catch (err) {
    next(err);
  }
});

router.delete('/runbooks/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!canManageKnowledge(req)) throw new AppError(403, 'Insufficient permissions');
    const client = getRequestClient(req);
    await client.query(
      `DELETE FROM service_runbook_links WHERE id = $1 AND tenant_id = current_tenant_id()`,
      [req.params.id],
    );
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

router.get(
  '/incidents/:incidentId/suggestions',
  validateQuery(rankedSuggestionsQuerySchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const client = getRequestClient(req);
      const incidentId = String(req.params.incidentId);
      const limit = Number((req.query as Record<string, unknown>).limit ?? 5);
      const incidentRes = await client.query(
        `SELECT i.id, i.caller_id, i.title, i.description, i.category, i.subcategory, s.name AS service_name
         FROM incidents i
         LEFT JOIN services s ON s.id = i.service_id
         WHERE i.id = $1::uuid`,
        [incidentId],
      );
      if (incidentRes.rows.length === 0) throw NotFound('Incident not found');
      const incident = incidentRes.rows[0];
      if (!isFulfillerRole(req) && incident.caller_id !== req.user!.id) {
        throw new AppError(403, 'Insufficient permissions');
      }
      const suggestions = await client.query(
        `WITH ctx AS (
           SELECT
             $1::uuid AS incident_id,
             COALESCE($2::text, '') AS title,
             COALESCE($3::text, '') AS description,
             COALESCE($4::text, '') AS category,
             COALESCE($5::text, '') AS subcategory,
             COALESCE($6::text, '') AS service_name
         ),
         usage_stats AS (
           SELECT
             r.kb_id,
             COUNT(*)::int AS total_resolutions,
             COUNT(*) FILTER (WHERE COALESCE(i.category, '') = (SELECT category FROM ctx))::int AS same_category_resolutions,
             COUNT(*) FILTER (
               WHERE COALESCE(s.name, '') = (SELECT service_name FROM ctx)
             )::int AS same_service_resolutions
           FROM incident_kb_resolutions r
           JOIN incidents i ON i.id = r.incident_id
           LEFT JOIN services s ON s.id = i.service_id
           GROUP BY r.kb_id
         ),
         ranked AS (
           SELECT
             a.id,
             a.number,
             a.title,
             LEFT(COALESCE(a.content, ''), 260) AS excerpt,
             a.category_id,
             kc.name AS category_name,
             a.updated_at,
             a.view_count,
             COALESCE(u.total_resolutions, 0)::int AS resolution_count,
             (
               LEAST(COALESCE(u.total_resolutions, 0) * 2, 18)
               + LEAST(COALESCE(u.same_category_resolutions, 0) * 8, 24)
               + LEAST(COALESCE(u.same_service_resolutions, 0) * 8, 24)
               + CASE
                 WHEN (SELECT category FROM ctx) <> ''
                      AND kc.name IS NOT NULL
                      AND (kc.name ILIKE (SELECT category FROM ctx)
                        OR kc.name ILIKE ('%' || (SELECT category FROM ctx) || '%'))
                 THEN 10 ELSE 0
               END
               + CASE
                 WHEN (SELECT service_name FROM ctx) <> ''
                      AND (
                        a.title ILIKE ('%' || (SELECT service_name FROM ctx) || '%')
                        OR a.content ILIKE ('%' || (SELECT service_name FROM ctx) || '%')
                      )
                 THEN 8 ELSE 0
               END
               + (
                 ts_rank_cd(
                   a.search_vector,
                   plainto_tsquery(
                     'simple',
                     TRIM(CONCAT_WS(
                       ' ',
                       (SELECT title FROM ctx),
                       (SELECT description FROM ctx),
                       (SELECT category FROM ctx),
                       (SELECT subcategory FROM ctx),
                       (SELECT service_name FROM ctx)
                     ))
                   )
                 ) * 30
               )
             )::numeric(10, 2) AS suggestion_score
           FROM knowledge_articles a
           LEFT JOIN knowledge_categories kc ON kc.id = a.category_id
           LEFT JOIN usage_stats u ON u.kb_id = a.id
           WHERE a.tenant_id = current_tenant_id()
             AND a.status = 'published'
             AND knowledge_article_readable(a.id, a.status, a.valid_to, a.knowledge_base_id)
             AND (
               a.search_vector @@ plainto_tsquery(
                 'simple',
                 TRIM(CONCAT_WS(
                   ' ',
                   (SELECT title FROM ctx),
                   (SELECT description FROM ctx),
                   (SELECT category FROM ctx),
                   (SELECT subcategory FROM ctx),
                   (SELECT service_name FROM ctx)
                 ))
               )
               OR EXISTS (
                 SELECT 1 FROM knowledge_article_translations kat
                 WHERE kat.article_id = a.id
                   AND kat.search_vector @@ plainto_tsquery(
                     'simple',
                     TRIM(CONCAT_WS(
                       ' ',
                       (SELECT title FROM ctx),
                       (SELECT description FROM ctx),
                       (SELECT category FROM ctx),
                       (SELECT subcategory FROM ctx),
                       (SELECT service_name FROM ctx)
                     ))
                   )
               )
               OR COALESCE(u.total_resolutions, 0) > 0
               OR (
                 (SELECT category FROM ctx) <> ''
                 AND kc.name IS NOT NULL
                 AND (kc.name ILIKE (SELECT category FROM ctx)
                   OR kc.name ILIKE ('%' || (SELECT category FROM ctx) || '%'))
               )
             )
         )
         SELECT *
         FROM ranked
         ORDER BY suggestion_score DESC, resolution_count DESC, updated_at DESC
         LIMIT $7::int`,
        [
          incident.id,
          incident.title,
          incident.description,
          incident.category,
          incident.subcategory,
          incident.service_name,
          limit,
        ],
      );
      const visible = suggestions.rows.filter((row: { suggestion_score: string }) => Number(row.suggestion_score) > 0);
      res.json({ articles: await localizeKnowledgeArticles(req, client, visible, false) });
    } catch (err) {
      next(err);
    }
  },
);

router.get('/incidents/:incidentId/resolutions', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const rows = await client.query(
      `SELECT r.*, a.number AS kb_number, a.title AS kb_title, a.status AS kb_status, u.display_name AS resolved_by_name
       FROM incident_kb_resolutions r
       JOIN knowledge_articles a ON a.id = r.kb_id
       LEFT JOIN users u ON u.id = r.resolved_by
       WHERE r.incident_id = $1 AND a.tenant_id = current_tenant_id()
         AND knowledge_article_readable(a.id, a.status, a.valid_to, a.knowledge_base_id)
       ORDER BY r.applied_at DESC`,
      [req.params.incidentId],
    );
    res.json({ resolutions: await localizeKnowledgeTitleRows(req, client, rows.rows, 'kb_id', 'kb_title') });
  } catch (err) {
    next(err);
  }
});

router.post('/incidents/:incidentId/resolutions', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const { kb_id } = req.body || {};
    if (!kb_id) throw new AppError(400, 'kb_id is required');
    const kb = await client.query(
      `SELECT id FROM knowledge_articles a
       WHERE a.id = $1 AND a.tenant_id = current_tenant_id() AND a.status = 'published'
         AND knowledge_article_readable(a.id, a.status, a.valid_to, a.knowledge_base_id)`,
      [kb_id],
    );
    if (kb.rows.length === 0) throw NotFound('Published article not found');
    await client.query(
      `INSERT INTO incident_kb_resolutions (incident_id, kb_id, resolved_by)
       VALUES ($1, $2, $3)
       ON CONFLICT (incident_id, kb_id) DO NOTHING`,
      [req.params.incidentId, kb_id, req.user!.id],
    );
    res.status(201).json({ success: true });
  } catch (err) {
    next(err);
  }
});

router.get('/articles/:id/ratings', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const visible = await client.query(
      `SELECT 1 FROM knowledge_articles a
       WHERE a.id = $1 AND knowledge_article_readable(a.id, a.status, a.valid_to, a.knowledge_base_id)`,
      [req.params.id],
    );
    if (visible.rows.length === 0) throw NotFound('Knowledge article not found');
    const row = await client.query(
      `SELECT
         COUNT(*) FILTER (WHERE rating = 1)::int AS thumbs_up,
         COUNT(*) FILTER (WHERE rating = -1)::int AS thumbs_down,
         (SELECT rating FROM kb_article_ratings WHERE article_id = $1 AND user_id = $2 LIMIT 1) AS my_rating
       FROM kb_article_ratings
       WHERE article_id = $1 AND tenant_id = current_tenant_id()`,
      [req.params.id, req.user!.id],
    );
    res.json({ thumbs_up: row.rows[0].thumbs_up, thumbs_down: row.rows[0].thumbs_down, my_rating: row.rows[0].my_rating ?? null });
  } catch (err) {
    next(err);
  }
});

router.post('/articles/:id/rate', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const { rating, comment } = req.body || {};
    if (rating !== 1 && rating !== -1 && rating !== null) {
      throw new AppError(400, 'rating must be 1, -1, or null (to remove)');
    }
    const visible = await client.query(
      `SELECT status FROM knowledge_articles a
       WHERE a.id = $1 AND a.status = 'published'
         AND knowledge_article_readable(a.id, a.status, a.valid_to, a.knowledge_base_id)`,
      [req.params.id],
    );
    if (visible.rows.length === 0) throw NotFound('Published article not found');
    if (rating === null) {
      await client.query(
        `DELETE FROM kb_article_ratings WHERE article_id = $1 AND user_id = $2 AND tenant_id = current_tenant_id()`,
        [req.params.id, req.user!.id],
      );
    } else {
      await client.query(
        `INSERT INTO kb_article_ratings (article_id, user_id, tenant_id, rating)
         VALUES ($1, $2, current_tenant_id(), $3)
         ON CONFLICT (article_id, user_id) DO UPDATE SET rating = EXCLUDED.rating`,
        [req.params.id, req.user!.id, rating],
      );
    }
    if (typeof comment === 'string' && comment.trim()) {
      await client.query(
        `INSERT INTO kb_article_feedback (tenant_id, article_id, user_id, kind, body)
         VALUES (current_tenant_id(), $1, $2, 'comment', $3)`,
        [req.params.id, req.user!.id, comment.trim()],
      );
    }
    const row = await client.query(
      `SELECT
         COUNT(*) FILTER (WHERE rating = 1)::int AS thumbs_up,
         COUNT(*) FILTER (WHERE rating = -1)::int AS thumbs_down
       FROM kb_article_ratings
       WHERE article_id = $1 AND tenant_id = current_tenant_id()`,
      [req.params.id],
    );
    res.json({ thumbs_up: row.rows[0].thumbs_up, thumbs_down: row.rows[0].thumbs_down, my_rating: rating });
  } catch (err) {
    next(err);
  }
});

router.get('/suggestions-by-text', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const title = String((req.query as Record<string, unknown>).title ?? '');
    const description = String((req.query as Record<string, unknown>).description ?? '');
    const category = String((req.query as Record<string, unknown>).category ?? '');
    const limit = Math.min(Number((req.query as Record<string, unknown>).limit ?? 6), 20);
    const suggestions = await client.query(
      `SELECT a.id, a.number, a.title, LEFT(COALESCE(a.content, ''), 260) AS excerpt,
              a.category_id, kc.name AS category_name, a.updated_at, a.view_count, 0::int AS resolution_count,
              (CASE WHEN $3::text <> '' AND kc.name IS NOT NULL AND (kc.name ILIKE $3 OR kc.name ILIKE ('%' || $3 || '%')) THEN 10 ELSE 0 END
               + ts_rank_cd(a.search_vector,
                            plainto_tsquery('simple', TRIM(CONCAT_WS(' ', $1::text, $2::text, $3::text)))) * 30
              )::numeric(10, 2) AS suggestion_score
       FROM knowledge_articles a
       LEFT JOIN knowledge_categories kc ON kc.id = a.category_id
       WHERE a.tenant_id = current_tenant_id()
         AND a.status = 'published'
         AND knowledge_article_readable(a.id, a.status, a.valid_to, a.knowledge_base_id)
         AND (
           a.search_vector @@ plainto_tsquery('simple', TRIM(CONCAT_WS(' ', $1::text, $2::text, $3::text)))
           OR EXISTS (
             SELECT 1 FROM knowledge_article_translations kat
             WHERE kat.article_id = a.id
               AND kat.search_vector @@ plainto_tsquery('simple', TRIM(CONCAT_WS(' ', $1::text, $2::text, $3::text)))
           )
           OR ($3::text <> '' AND kc.name IS NOT NULL AND (kc.name ILIKE $3 OR kc.name ILIKE ('%' || $3 || '%')))
         )
         AND (
           CASE WHEN $3::text <> '' AND kc.name IS NOT NULL AND (kc.name ILIKE $3 OR kc.name ILIKE ('%' || $3 || '%')) THEN 10 ELSE 0 END
           + ts_rank_cd(a.search_vector,
                        plainto_tsquery('simple', TRIM(CONCAT_WS(' ', $1::text, $2::text, $3::text)))) * 30
         ) > 0
       ORDER BY suggestion_score DESC, a.updated_at DESC
       LIMIT $4::int`,
      [title, description, category, limit],
    );
    res.json({ articles: await localizeKnowledgeArticles(req, client, suggestions.rows, false) });
  } catch (err) {
    next(err);
  }
});

export default router;
