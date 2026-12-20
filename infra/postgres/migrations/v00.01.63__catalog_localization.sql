-- SPDX-License-Identifier: AGPL-3.0-only
-- Per-locale overlays for catalog categories, service items, and request-form copy.
-- English stays on the parent rows. Missing translations fall back to English.

CREATE TABLE IF NOT EXISTS service_category_translations (
  id          uuid        PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  category_id uuid        NOT NULL REFERENCES service_categories(id) ON DELETE CASCADE,
  locale      text        NOT NULL,
  name        text,
  description text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT service_category_translations_locale_check
    CHECK (locale IN ('de', 'de-ch', 'fr', 'it')),
  UNIQUE (tenant_id, category_id, locale)
);

CREATE INDEX IF NOT EXISTS idx_service_category_translations_lookup
  ON service_category_translations(tenant_id, category_id, locale);
CREATE INDEX IF NOT EXISTS idx_service_category_translations_name_trgm
  ON service_category_translations USING gin (name gin_trgm_ops);

DROP TRIGGER IF EXISTS trg_service_category_translations_updated_at ON service_category_translations;
CREATE TRIGGER trg_service_category_translations_updated_at
  BEFORE UPDATE ON service_category_translations
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TABLE IF NOT EXISTS service_item_translations (
  id                uuid        PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id         uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  service_item_id   uuid        NOT NULL REFERENCES service_items(id) ON DELETE CASCADE,
  locale            text        NOT NULL,
  name              text,
  short_description text,
  description       text,
  form_labels       jsonb       NOT NULL DEFAULT '{"fields": {}}'::jsonb,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT service_item_translations_locale_check
    CHECK (locale IN ('de', 'de-ch', 'fr', 'it')),
  UNIQUE (tenant_id, service_item_id, locale)
);

CREATE INDEX IF NOT EXISTS idx_service_item_translations_lookup
  ON service_item_translations(tenant_id, service_item_id, locale);
CREATE INDEX IF NOT EXISTS idx_service_item_translations_name_trgm
  ON service_item_translations USING gin (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_service_item_translations_short_desc_trgm
  ON service_item_translations USING gin (short_description gin_trgm_ops);

DROP TRIGGER IF EXISTS trg_service_item_translations_updated_at ON service_item_translations;
CREATE TRIGGER trg_service_item_translations_updated_at
  BEFORE UPDATE ON service_item_translations
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

ALTER TABLE service_category_translations ENABLE ROW LEVEL SECURITY;
ALTER TABLE service_category_translations FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_service_category_translations ON service_category_translations;
CREATE POLICY tenant_isolation_service_category_translations ON service_category_translations
  FOR ALL USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

ALTER TABLE service_item_translations ENABLE ROW LEVEL SECURITY;
ALTER TABLE service_item_translations FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_service_item_translations ON service_item_translations;
CREATE POLICY tenant_isolation_service_item_translations ON service_item_translations
  FOR ALL USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON service_category_translations TO nova_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON service_item_translations TO nova_runtime;
