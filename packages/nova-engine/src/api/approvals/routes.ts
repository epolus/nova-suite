/* SPDX-License-Identifier: AGPL-3.0-only */
// ─── Nova Suite – Approvals Route ───────────────────────────
// GET /api/approvals/pending-count  → { count: N }
// GET /api/approvals                → list of pending approvals for current user

import { Router, Request, Response, NextFunction } from 'express';
import { authenticate, setTenantRLS, releaseTenantClient, getRequestClient } from '../../middleware/auth';
import { countPendingApprovals } from './pending';
import { loadItemTranslations, resolveCatalogRequestLocale } from '../catalog/localization';
import { loadKnowledgeArticleTranslations, resolveKnowledgeText } from '../knowledge/localization';
import { resolveCatalogText } from '@nova-suite/shared';

const router = Router();
router.use(authenticate, setTenantRLS, releaseTenantClient);

// ─── GET /api/approvals/pending-count ──────────────────────
router.get('/pending-count', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const count = await countPendingApprovals(client, {
      groupOnly: req.query.scope === 'group',
    });
    res.json({ count });
  } catch (err) {
    next(err);
  }
});

// ─── GET /api/approvals ─────────────────────────────────────
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const groupOnly = req.query.scope === 'group';
    const result = await client.query(`
      ${groupOnly ? '' : `-- Change approvals (direct)
      SELECT
        'change'::text        AS type,
        ca.id::text           AS approval_id,
        ca.approval_type,
        c.id::text            AS entity_id,
        c.number              AS entity_number,
        c.title               AS entity_title,
        NULL::text            AS service_item_id,
        ca.created_at
      FROM change_approvals ca
      JOIN changes c ON c.id = ca.change_id
                    AND c.tenant_id = current_tenant_id()
      WHERE ca.tenant_id = current_tenant_id()
        AND ca.approver_user_id = current_user_id()
        AND ca.status = 'pending'

      UNION ALL`}

      -- Change approvals (via group)
      SELECT
        'change'::text,
        ca.id::text,
        ca.approval_type,
        c.id::text,
        c.number,
        c.title,
        NULL::text,
        ca.created_at
      FROM change_approvals ca
      JOIN changes c ON c.id = ca.change_id
                    AND c.tenant_id = current_tenant_id()
      JOIN assignment_group_members agm
        ON agm.group_id = ca.approver_group_id
       AND agm.tenant_id = current_tenant_id()
       AND agm.user_id = current_user_id()
      WHERE ca.tenant_id = current_tenant_id()
        AND ca.status = 'pending'
        AND ca.approver_user_id IS NULL

      UNION ALL

      -- KB article approvals (via group)
      SELECT
        'knowledge'::text,
        kaa.id::text,
        'knowledge_review'::text,
        ka.id::text,
        ka.number,
        ka.title,
        NULL::text,
        ka.created_at
      FROM kb_article_approvals kaa
      JOIN knowledge_articles ka ON ka.id = kaa.article_id
                                 AND ka.tenant_id = current_tenant_id()
      JOIN assignment_group_members agm
        ON agm.group_id = kaa.assignment_group_id
       AND agm.tenant_id = current_tenant_id()
       AND agm.user_id = current_user_id()
      WHERE kaa.tenant_id = current_tenant_id()
        AND kaa.status = 'pending'
        AND kaa.step_order = (
          SELECT MIN(step_order) FROM kb_article_approvals pending
          WHERE pending.article_id = kaa.article_id
            AND pending.status = 'pending'
        )

      ${groupOnly ? '' : `UNION ALL

      -- Request approval tasks assigned to the user (e.g. group_manager mode)
      SELECT
        'request'::text,
        rt.id::text AS approval_id,
        'assignee'::text AS approval_type,
        r.id::text AS entity_id,
        r.number AS entity_number,
        COALESCE(si.name, rt.name, 'Request approval') AS entity_title,
        si.id::text AS service_item_id,
        rt.created_at
      FROM request_tasks rt
      JOIN requests r ON r.id = rt.request_id
                    AND r.tenant_id = current_tenant_id()
      LEFT JOIN service_items si ON si.id = r.service_item_id
      WHERE rt.tenant_id = current_tenant_id()
        AND rt.task_type = 'approval'
        AND rt.status = 'in_progress'
        AND rt.assigned_to = current_user_id()

      UNION ALL

      -- Request approval tasks (manager approval)
      SELECT
        'request'::text,
        rt.id::text AS approval_id,
        'manager'::text AS approval_type,
        r.id::text AS entity_id,
        r.number AS entity_number,
        COALESCE(si.name, rt.name, 'Request approval') AS entity_title,
        si.id::text AS service_item_id,
        rt.created_at
      FROM request_tasks rt
      JOIN requests r ON r.id = rt.request_id
                    AND r.tenant_id = current_tenant_id()
      JOIN users subject_u ON subject_u.id = COALESCE(r.requested_for, r.requester_id)
      LEFT JOIN service_items si ON si.id = r.service_item_id
      WHERE rt.tenant_id = current_tenant_id()
        AND rt.task_type = 'approval'
        AND rt.status = 'in_progress'
        AND rt.assigned_to IS NULL
        AND rt.assigned_group_id IS NULL
        AND subject_u.manager_id = current_user_id()
        AND COALESCE(r.requested_for, r.requester_id) <> current_user_id()`}

      UNION ALL

      -- Request approval tasks (group approval)
      SELECT
        'request'::text,
        rt.id::text AS approval_id,
        'group'::text AS approval_type,
        r.id::text AS entity_id,
        r.number AS entity_number,
        COALESCE(si.name, rt.name, 'Request approval') AS entity_title,
        si.id::text AS service_item_id,
        rt.created_at
      FROM request_tasks rt
      JOIN requests r ON r.id = rt.request_id
                    AND r.tenant_id = current_tenant_id()
      LEFT JOIN service_items si ON si.id = r.service_item_id
      JOIN assignment_group_members agm
        ON agm.group_id = rt.assigned_group_id
       AND agm.tenant_id = current_tenant_id()
       AND agm.user_id = current_user_id()
      WHERE rt.tenant_id = current_tenant_id()
        AND rt.task_type = 'approval'
        AND rt.status = 'in_progress'
        AND rt.assigned_group_id IS NOT NULL
        AND (rt.assigned_to IS NULL OR rt.assigned_to = current_user_id())

      ORDER BY created_at ASC
    `);
    const locale = await resolveCatalogRequestLocale(req, client);
    const itemIds = [...new Set(
      result.rows
        .map((row: { service_item_id?: string | null }) => row.service_item_id)
        .filter((id: string | null | undefined): id is string => Boolean(id)),
    )];
    const translations = await loadItemTranslations(client, itemIds);
    const knowledgeIds = [...new Set(
      result.rows
        .filter((row: { type?: string; entity_id?: string }) => row.type === 'knowledge' && row.entity_id)
        .map((row: { entity_id: string }) => row.entity_id),
    )];
    const knowledgeTranslations = await loadKnowledgeArticleTranslations(client, knowledgeIds);
    const approvals = result.rows.map((row: { type?: string; entity_id?: string; entity_title: string; service_item_id?: string | null }) => {
      if (row.type === 'knowledge' && row.entity_id) {
        return {
          ...row,
          entity_title: resolveKnowledgeText(
            row.entity_title,
            knowledgeTranslations.get(row.entity_id) || [],
            locale,
            'title',
          ) || row.entity_title,
        };
      }
      if (!row.service_item_id) return row;
      return {
        ...row,
        entity_title: resolveCatalogText(
          row.entity_title,
          translations.get(row.service_item_id) || [],
          locale,
          'name',
        ) || row.entity_title,
      };
    });
    res.json({ approvals });
  } catch (err) {
    next(err);
  }
});

export default router;
