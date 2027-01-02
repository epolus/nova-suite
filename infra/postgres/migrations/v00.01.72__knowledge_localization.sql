-- SPDX-License-Identifier: AGPL-3.0-only
-- Per-locale overlays for knowledge articles and categories.
-- English stays on the parent rows. Missing translations fall back to English.

CREATE TABLE IF NOT EXISTS knowledge_category_translations (
  id          uuid        PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  category_id uuid        NOT NULL REFERENCES knowledge_categories(id) ON DELETE CASCADE,
  locale      text        NOT NULL,
  name        text,
  description text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT knowledge_category_translations_locale_check
    CHECK (locale IN ('de', 'de-ch', 'fr', 'it')),
  UNIQUE (tenant_id, category_id, locale)
);

CREATE INDEX IF NOT EXISTS idx_knowledge_category_translations_lookup
  ON knowledge_category_translations(tenant_id, category_id, locale);
CREATE INDEX IF NOT EXISTS idx_knowledge_category_translations_name_trgm
  ON knowledge_category_translations USING gin (name gin_trgm_ops);

DROP TRIGGER IF EXISTS trg_knowledge_category_translations_updated_at ON knowledge_category_translations;
CREATE TRIGGER trg_knowledge_category_translations_updated_at
  BEFORE UPDATE ON knowledge_category_translations
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TABLE IF NOT EXISTS knowledge_article_translations (
  id          uuid        PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  article_id  uuid        NOT NULL REFERENCES knowledge_articles(id) ON DELETE CASCADE,
  locale      text        NOT NULL,
  title       text,
  content     text,
  search_vector tsvector GENERATED ALWAYS AS (
    to_tsvector('simple', COALESCE(title, '') || ' ' || COALESCE(content, ''))
  ) STORED,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT knowledge_article_translations_locale_check
    CHECK (locale IN ('de', 'de-ch', 'fr', 'it')),
  UNIQUE (tenant_id, article_id, locale)
);

CREATE INDEX IF NOT EXISTS idx_knowledge_article_translations_lookup
  ON knowledge_article_translations(tenant_id, article_id, locale);
CREATE INDEX IF NOT EXISTS idx_knowledge_article_translations_title_trgm
  ON knowledge_article_translations USING gin (title gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_knowledge_article_translations_search_vector
  ON knowledge_article_translations USING gin (search_vector);

DROP TRIGGER IF EXISTS trg_knowledge_article_translations_updated_at ON knowledge_article_translations;
CREATE TRIGGER trg_knowledge_article_translations_updated_at
  BEFORE UPDATE ON knowledge_article_translations
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

ALTER TABLE knowledge_category_translations ENABLE ROW LEVEL SECURITY;
ALTER TABLE knowledge_category_translations FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_knowledge_category_translations ON knowledge_category_translations;
CREATE POLICY tenant_isolation_knowledge_category_translations ON knowledge_category_translations
  FOR ALL USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

ALTER TABLE knowledge_article_translations ENABLE ROW LEVEL SECURITY;
ALTER TABLE knowledge_article_translations FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_knowledge_article_translations ON knowledge_article_translations;
CREATE POLICY tenant_isolation_knowledge_article_translations ON knowledge_article_translations
  FOR ALL USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON knowledge_category_translations TO nova_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON knowledge_article_translations TO nova_runtime;
