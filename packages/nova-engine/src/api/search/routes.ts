/* SPDX-License-Identifier: AGPL-3.0-only */
// ─── Nova Suite – Global Search Route ───
// GET /api/search?q=term&limit=20
//
// Fuzzy search across incidents, changes, problems, knowledge articles,
// configuration items, and service catalog items.
//
// Scoring priority per row:
//   1.00  exact number match         (lower(number) = lower(q))
//   0.80  number prefix              (number ILIKE q || '%')
//   0.60  number substring           (number ILIKE '%' || q || '%')
//   0.50  title substring            (title  ILIKE '%' || q || '%')
//   0.xx  pg_trgm similarity on title/number (fuzzy fallback, threshold 0.10)
//
// All queries are tenant-scoped via RLS session vars set by middleware.

import { Router, Request, Response, NextFunction } from 'express';
import { authenticate, setTenantRLS, releaseTenantClient, getRequestClient } from '../../middleware/auth';
import { db } from '../../data/db';
import { isFulfillerRole } from '../roles';
import {
  loadCategoryTranslations,
  loadItemTranslations,
  overlayCategory,
  resolveCatalogRequestLocale,
} from '../catalog/localization';
import { loadKnowledgeArticleTranslations, resolveKnowledgeText } from '../knowledge/localization';
import { resolveCatalogText } from '@nova-suite/shared';

const router = Router();
router.use(authenticate, setTenantRLS, releaseTenantClient);

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = getRequestClient(req);
    const q = String(req.query.q ?? '').trim();
    const parsedLimit = Number(req.query.limit ?? 20);
    const limit = Number.isFinite(parsedLimit)
      ? Math.min(Math.max(Math.trunc(parsedLimit), 1), 50)
      : 20;
    const typeFilter: string | null = req.query.type ? String(req.query.type) : null;

    if (!q || q.length < 2) {
      res.json({ results: [] });
      return;
    }

    const isFulfiller = isFulfillerRole(req);
    const qLike = escapeLikePattern(q);

    // Run inside a read-only transaction so SET LOCAL pg_trgm.similarity_threshold = 0.10
    // applies to GIN trigram `%` operators without leaking session state.
    const result = await db.withTransaction(
      client,
      async (tx) => {
        await tx.query('SET LOCAL pg_trgm.similarity_threshold = 0.10');
        return tx.query(
          `
          WITH ranked AS (

            -- ── Incidents ──────────────────────────────────────────
            (SELECT
              'incident'::text              AS type,
              i.id::text                    AS id,
              i.number                      AS identifier,
              i.title                       AS title,
              (i.status || ' · P' || i.priority) AS subtitle,
              '/incidents/' || i.id         AS path,
              GREATEST(
                CASE WHEN lower(i.number) = lower($1)                    THEN 1.00 ELSE 0 END,
                CASE WHEN i.number ILIKE $5 || '%' ESCAPE '\\'            THEN 0.80 ELSE 0 END,
                CASE WHEN i.number ILIKE '%' || $5 || '%' ESCAPE '\\'     THEN 0.60 ELSE 0 END,
                CASE WHEN i.title  ILIKE '%' || $5 || '%' ESCAPE '\\'     THEN 0.50 ELSE 0 END,
                similarity(i.title,  $1) * 0.9,
                similarity(i.number, $1) * 0.7
              )                             AS score
            FROM incidents i
            WHERE (
              lower(i.number) = lower($1)
              OR i.number ILIKE $5 || '%' ESCAPE '\\'
              OR i.number ILIKE '%' || $5 || '%' ESCAPE '\\'
              OR i.title  ILIKE '%' || $5 || '%' ESCAPE '\\'
              OR i.title  % $1
              OR i.number % $1
            )
            AND ($4::boolean OR i.caller_id = current_user_id())
            ORDER BY score DESC
            LIMIT 25)

            UNION ALL

            -- ── Changes ────────────────────────────────────────────
            (SELECT
              'change'::text,
              c.id::text,
              c.number,
              c.title,
              c.status::text,
              '/changes/' || c.id,
              GREATEST(
                CASE WHEN lower(c.number) = lower($1)                    THEN 1.00 ELSE 0 END,
                CASE WHEN c.number ILIKE $5 || '%' ESCAPE '\\'            THEN 0.80 ELSE 0 END,
                CASE WHEN c.number ILIKE '%' || $5 || '%' ESCAPE '\\'     THEN 0.60 ELSE 0 END,
                CASE WHEN c.title  ILIKE '%' || $5 || '%' ESCAPE '\\'     THEN 0.50 ELSE 0 END,
                similarity(c.title,  $1) * 0.9,
                similarity(c.number, $1) * 0.7
              )
            FROM changes c
            WHERE (
              lower(c.number) = lower($1)
              OR c.number ILIKE $5 || '%' ESCAPE '\\'
              OR c.number ILIKE '%' || $5 || '%' ESCAPE '\\'
              OR c.title  ILIKE '%' || $5 || '%' ESCAPE '\\'
              OR c.title  % $1
              OR c.number % $1
            )
            AND $4::boolean
            ORDER BY 7 DESC
            LIMIT 25)

            UNION ALL

            -- ── Problems ───────────────────────────────────────────
            (SELECT
              'problem'::text,
              p.id::text,
              p.number,
              p.title,
              p.status::text,
              '/problems/' || p.id,
              GREATEST(
                CASE WHEN lower(p.number) = lower($1)                    THEN 1.00 ELSE 0 END,
                CASE WHEN p.number ILIKE $5 || '%' ESCAPE '\\'            THEN 0.80 ELSE 0 END,
                CASE WHEN p.number ILIKE '%' || $5 || '%' ESCAPE '\\'     THEN 0.60 ELSE 0 END,
                CASE WHEN p.title  ILIKE '%' || $5 || '%' ESCAPE '\\'     THEN 0.50 ELSE 0 END,
                similarity(p.title,  $1) * 0.9,
                similarity(p.number, $1) * 0.7
              )
            FROM problems p
            WHERE (
              lower(p.number) = lower($1)
              OR p.number ILIKE $5 || '%' ESCAPE '\\'
              OR p.number ILIKE '%' || $5 || '%' ESCAPE '\\'
              OR p.title  ILIKE '%' || $5 || '%' ESCAPE '\\'
              OR p.title  % $1
              OR p.number % $1
            )
            ORDER BY 7 DESC
            LIMIT 25)

            UNION ALL

            -- ── Knowledge Articles ──────────────────────────────────
            (SELECT
              'knowledge'::text,
              ka.id::text,
              ka.number,
              ka.title,
              ka.status::text,
              '/knowledge?articleId=' || ka.id,
              GREATEST(
                CASE WHEN lower(ka.number) = lower($1)                   THEN 1.00 ELSE 0 END,
                CASE WHEN ka.number ILIKE $5 || '%' ESCAPE '\\'           THEN 0.80 ELSE 0 END,
                CASE WHEN ka.number ILIKE '%' || $5 || '%' ESCAPE '\\'    THEN 0.60 ELSE 0 END,
                CASE WHEN ka.title  ILIKE '%' || $5 || '%' ESCAPE '\\'    THEN 0.50 ELSE 0 END,
                similarity(ka.title,  $1) * 0.9,
                similarity(ka.number, $1) * 0.7
              )
            FROM knowledge_articles ka
            WHERE (
              lower(ka.number) = lower($1)
              OR ka.number ILIKE $5 || '%' ESCAPE '\\'
              OR ka.number ILIKE '%' || $5 || '%' ESCAPE '\\'
              OR ka.title  ILIKE '%' || $5 || '%' ESCAPE '\\'
              OR ka.content ILIKE '%' || $5 || '%' ESCAPE '\\'
              OR ka.title  % $1
              OR ka.number % $1
              OR EXISTS (
                SELECT 1 FROM knowledge_article_translations kat
                WHERE kat.article_id = ka.id
                  AND (
                    kat.title ILIKE '%' || $5 || '%' ESCAPE '\\'
                    OR kat.content ILIKE '%' || $5 || '%' ESCAPE '\\'
                    OR kat.title % $1
                  )
              )
            )
            AND ka.status = 'published'
            AND (ka.valid_to IS NULL OR ka.valid_to >= CURRENT_DATE)
            AND knowledge_article_readable(ka.id, ka.status, ka.valid_to, ka.knowledge_base_id)
            ORDER BY 7 DESC
            LIMIT 25)

            UNION ALL

            -- ── Configuration Items ─────────────────────────────────
            (SELECT
              'ci'::text,
              ci.id::text,
              ci.name,
              COALESCE(ci.display_name, ci.name),
              cc.name,
              '/cmdb/' || ci.id,
              GREATEST(
                CASE WHEN lower(ci.name) = lower($1)                          THEN 1.00 ELSE 0 END,
                CASE WHEN ci.name ILIKE $5 || '%' ESCAPE '\\'                  THEN 0.80 ELSE 0 END,
                CASE WHEN ci.name         ILIKE '%' || $5 || '%' ESCAPE '\\'   THEN 0.60 ELSE 0 END,
                CASE WHEN ci.display_name ILIKE '%' || $5 || '%' ESCAPE '\\'   THEN 0.50 ELSE 0 END,
                similarity(COALESCE(ci.display_name, ci.name), $1) * 0.9,
                similarity(ci.name, $1) * 0.7
              )
            FROM configuration_items ci
            JOIN ci_classes cc ON cc.id = ci.class_id
            WHERE (
              lower(ci.name) = lower($1)
              OR ci.name         ILIKE $5 || '%' ESCAPE '\\'
              OR ci.name         ILIKE '%' || $5 || '%' ESCAPE '\\'
              OR ci.display_name ILIKE '%' || $5 || '%' ESCAPE '\\'
              OR ci.display_name % $1
              OR ci.name         % $1
            )
            -- Fulfillers see all CIs; ESS users see CIs they manage or are assigned to
            -- (mirrors GET /api/cmdb/items/:id access and incident caller_id scoping)
            AND (
              $4::boolean
              OR ci.managed_by = current_user_id()
              OR ci.assigned_to = current_user_id()
            )
            AND ($4::boolean OR ci.is_active = true)
            ORDER BY 7 DESC
            LIMIT 25)

            UNION ALL

            -- ── Service Catalog Items ───────────────────────────────
            (SELECT
              'catalog'::text,
              si.id::text,
              COALESCE(si.external_key, si.name),
              si.name,
              COALESCE(
                NULLIF(trim(both FROM concat_ws(' · ', sc.name, si.short_description)), ''),
                sc.name
              ),
              '/catalog/' || si.id,
              GREATEST(
                CASE WHEN lower(si.name) = lower($1)                                THEN 1.00 ELSE 0 END,
                CASE WHEN si.name ILIKE $5 || '%' ESCAPE '\\'                        THEN 0.80 ELSE 0 END,
                CASE WHEN si.name ILIKE '%' || $5 || '%' ESCAPE '\\'                 THEN 0.60 ELSE 0 END,
                CASE WHEN si.short_description ILIKE '%' || $5 || '%' ESCAPE '\\'    THEN 0.50 ELSE 0 END,
                CASE WHEN sc.name ILIKE '%' || $5 || '%' ESCAPE '\\'                 THEN 0.45 ELSE 0 END,
                CASE WHEN si.external_key ILIKE '%' || $5 || '%' ESCAPE '\\'         THEN 0.55 ELSE 0 END,
                similarity(si.name, $1) * 0.9,
                similarity(COALESCE(si.short_description, ''), $1) * 0.5,
                similarity(sc.name, $1) * 0.4
              )
            FROM service_items si
            JOIN service_categories sc ON sc.id = si.category_id
            WHERE (
              lower(si.name) = lower($1)
              OR si.name ILIKE $5 || '%' ESCAPE '\\'
              OR si.name ILIKE '%' || $5 || '%' ESCAPE '\\'
              OR si.short_description ILIKE '%' || $5 || '%' ESCAPE '\\'
              OR sc.name ILIKE '%' || $5 || '%' ESCAPE '\\'
              OR si.external_key ILIKE '%' || $5 || '%' ESCAPE '\\'
              OR si.name % $1
              OR si.short_description % $1
              OR sc.name % $1
              OR EXISTS (
                SELECT 1 FROM service_item_translations sit
                WHERE sit.service_item_id = si.id
                  AND (
                    sit.name ILIKE '%' || $5 || '%' ESCAPE '\\'
                    OR sit.short_description ILIKE '%' || $5 || '%' ESCAPE '\\'
                    OR sit.name % $1
                    OR sit.short_description % $1
                  )
              )
              OR EXISTS (
                SELECT 1 FROM service_category_translations sct
                WHERE sct.category_id = sc.id
                  AND (
                    sct.name ILIKE '%' || $5 || '%' ESCAPE '\\'
                    OR sct.name % $1
                  )
              )
            )
            AND si.is_active = true
            AND sc.is_active = true
            ORDER BY 7 DESC
            LIMIT 25)

          )
          SELECT type, id, identifier, title, subtitle, path, score
          FROM ranked
          WHERE ($3::text IS NULL OR type = $3)
          ORDER BY score DESC
          LIMIT $2
          `,
          [q, limit, typeFilter, isFulfiller, qLike],
        );
      },
      { readOnly: true },
    );

    const locale = await resolveCatalogRequestLocale(req, client);
    const catalogRows = result.rows.filter((row: { type: string }) => row.type === 'catalog');
    const itemIds = catalogRows.map((row: { id: string }) => row.id);
    const itemTranslations = await loadItemTranslations(client, itemIds);
    const itemCategories = itemIds.length === 0
      ? { rows: [] as Array<{ id: string; category_id: string; name: string; short_description: string | null; category_name: string }> }
      : await client.query<{ id: string; category_id: string; name: string; short_description: string | null; category_name: string }>(
        `SELECT si.id, si.category_id, si.name, si.short_description, sc.name AS category_name
         FROM service_items si
         JOIN service_categories sc ON sc.id = si.category_id
         WHERE si.id = ANY($1::uuid[])`,
        [itemIds],
      );
    const categoryTranslations = await loadCategoryTranslations(
      client,
      [...new Set(itemCategories.rows.map((row) => row.category_id))],
    );
    const itemsById = new Map(itemCategories.rows.map((row) => [row.id, row]));
    const knowledgeRows = result.rows.filter((row: { type: string }) => row.type === 'knowledge');
    const knowledgeTranslations = await loadKnowledgeArticleTranslations(
      client,
      knowledgeRows.map((row: { id: string }) => row.id),
    );
    const results = result.rows.map((row: { type: string; id: string; title: string; subtitle: string | null }) => {
      if (row.type === 'knowledge') {
        return {
          ...row,
          title: resolveKnowledgeText(row.title, knowledgeTranslations.get(row.id) || [], locale, 'title') || row.title,
        };
      }
      if (row.type !== 'catalog') return row;
      const item = itemsById.get(row.id);
      if (!item) return row;
      const translations = itemTranslations.get(item.id) || [];
      const category = overlayCategory(
        { id: item.category_id, name: item.category_name, description: null },
        categoryTranslations.get(item.category_id) || [],
        locale,
      );
      const name = resolveCatalogText(item.name, translations, locale, 'name') || item.name;
      const shortDescription = resolveCatalogText(item.short_description, translations, locale, 'short_description');
      return {
        ...row,
        title: name,
        subtitle: [category.name, shortDescription].filter(Boolean).join(' · ') || category.name,
      };
    });
    res.json({ results });
  } catch (err) {
    next(err);
  }
});

export default router;
