-- SPDX-License-Identifier: AGPL-3.0-only
-- Migration v00.01.55: Mark superseded published versions as outdated.
-- Separate from v00.01.54 because a new enum value cannot be used in the same transaction.

UPDATE knowledge_articles a
SET status = 'outdated',
    is_active = false
WHERE a.status = 'retired'
  AND EXISTS (
    SELECT 1
    FROM knowledge_articles newer
    WHERE newer.tenant_id = a.tenant_id
      AND newer.id <> a.id
      AND newer.version_no > a.version_no
      AND newer.status IN ('published', 'outdated', 'retired')
      AND COALESCE(newer.root_article_id, newer.id) = COALESCE(a.root_article_id, a.id)
  )
  AND EXISTS (
    SELECT 1
    FROM knowledge_articles published
    WHERE published.tenant_id = a.tenant_id
      AND published.status = 'published'
      AND COALESCE(published.root_article_id, published.id) = COALESCE(a.root_article_id, a.id)
  );
