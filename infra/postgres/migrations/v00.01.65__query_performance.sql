-- SPDX-License-Identifier: AGPL-3.0-only
-- Migration v00.01.65: indexes and stored search vectors for hot incident/KB queries.

CREATE INDEX IF NOT EXISTS idx_incidents_tenant_assigned
  ON incidents(tenant_id, assigned_to);
CREATE INDEX IF NOT EXISTS idx_incidents_tenant_ci
  ON incidents(tenant_id, configuration_item_id)
  WHERE configuration_item_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_incidents_description_trgm
  ON incidents USING gin (description gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_incidents_ola_resolution
  ON incidents(tenant_id, ola_resolution_due_at)
  WHERE ola_resolution_due_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_journal_incident_author_type
  ON incident_journal(incident_id, author_id, entry_type);

ALTER TABLE knowledge_articles
  ADD COLUMN IF NOT EXISTS search_vector tsvector
  GENERATED ALWAYS AS (
    to_tsvector('simple', COALESCE(title, '') || ' ' || COALESCE(content, ''))
  ) STORED;

CREATE INDEX IF NOT EXISTS idx_kb_articles_search_vector
  ON knowledge_articles USING gin (search_vector);
