-- SPDX-License-Identifier: AGPL-3.0-only
-- Migration v00.01.54: Knowledge bases, audience access, lifecycle, feedback, gaps.

ALTER TYPE kb_status ADD VALUE IF NOT EXISTS 'outdated';

CREATE TABLE IF NOT EXISTS knowledge_bases (
  id                    uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id             uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name                  text NOT NULL,
  description           text,
  owner_id              uuid REFERENCES users(id) ON DELETE SET NULL,
  audience_company_id   uuid REFERENCES companies(id) ON DELETE SET NULL,
  read_group_id         uuid REFERENCES assignment_groups(id) ON DELETE SET NULL,
  contribute_group_id   uuid REFERENCES assignment_groups(id) ON DELETE SET NULL,
  is_active             boolean NOT NULL DEFAULT true,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, name)
);
CREATE INDEX IF NOT EXISTS idx_knowledge_bases_tenant ON knowledge_bases(tenant_id, is_active);

ALTER TABLE knowledge_categories ADD COLUMN IF NOT EXISTS knowledge_base_id uuid REFERENCES knowledge_bases(id) ON DELETE CASCADE;
ALTER TABLE knowledge_articles ADD COLUMN IF NOT EXISTS knowledge_base_id uuid REFERENCES knowledge_bases(id) ON DELETE RESTRICT;
ALTER TABLE knowledge_articles ADD COLUMN IF NOT EXISTS valid_to date;
ALTER TABLE knowledge_articles ADD COLUMN IF NOT EXISTS owner_group_id uuid REFERENCES assignment_groups(id) ON DELETE SET NULL;
ALTER TABLE knowledge_articles ADD COLUMN IF NOT EXISTS template_key text;
ALTER TABLE knowledge_articles ADD COLUMN IF NOT EXISTS is_featured boolean NOT NULL DEFAULT false;
ALTER TABLE kb_approval_workflows ADD COLUMN IF NOT EXISTS knowledge_base_id uuid REFERENCES knowledge_bases(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS kb_article_feedback (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  article_id  uuid NOT NULL REFERENCES knowledge_articles(id) ON DELETE CASCADE,
  user_id     uuid REFERENCES users(id) ON DELETE SET NULL,
  kind        text NOT NULL CHECK (kind IN ('comment', 'flag')),
  body        text NOT NULL,
  status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  resolved_by uuid REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_kb_article_feedback_article ON kb_article_feedback(tenant_id, article_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_kb_article_feedback_open ON kb_article_feedback(tenant_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS knowledge_search_events (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id       uuid REFERENCES users(id) ON DELETE SET NULL,
  query         text NOT NULL,
  result_count  integer NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_knowledge_search_events_tenant ON knowledge_search_events(tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS knowledge_gaps (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  source        text NOT NULL CHECK (source IN ('search', 'incident', 'manual')),
  title         text NOT NULL,
  description   text,
  query         text,
  incident_id   uuid REFERENCES incidents(id) ON DELETE SET NULL,
  article_id    uuid REFERENCES knowledge_articles(id) ON DELETE SET NULL,
  status        text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'closed')),
  created_by    uuid REFERENCES users(id) ON DELETE SET NULL,
  assigned_to   uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_knowledge_gaps_tenant_status ON knowledge_gaps(tenant_id, status, updated_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_knowledge_gaps_open_search
  ON knowledge_gaps(tenant_id, lower(query))
  WHERE source = 'search' AND status <> 'closed' AND query IS NOT NULL;

INSERT INTO knowledge_bases (tenant_id, name, description)
SELECT t.id, 'Knowledge', 'Default knowledge base'
FROM tenants t
WHERE NOT EXISTS (
  SELECT 1 FROM knowledge_bases kb WHERE kb.tenant_id = t.id AND kb.name = 'Knowledge'
);

UPDATE knowledge_categories c
SET knowledge_base_id = kb.id
FROM knowledge_bases kb
WHERE kb.tenant_id = c.tenant_id
  AND kb.name = 'Knowledge'
  AND c.knowledge_base_id IS NULL;

UPDATE knowledge_articles a
SET knowledge_base_id = kb.id
FROM knowledge_bases kb
WHERE kb.tenant_id = a.tenant_id
  AND kb.name = 'Knowledge'
  AND a.knowledge_base_id IS NULL;

ALTER TABLE knowledge_categories DROP CONSTRAINT IF EXISTS knowledge_categories_tenant_id_parent_id_name_key;
DROP INDEX IF EXISTS uq_knowledge_categories_root_name;
CREATE UNIQUE INDEX IF NOT EXISTS uq_knowledge_categories_base_parent_name
  ON knowledge_categories(tenant_id, knowledge_base_id, parent_id, name)
  WHERE parent_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_knowledge_categories_base_root_name
  ON knowledge_categories(tenant_id, knowledge_base_id, name)
  WHERE parent_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_kb_articles_base ON knowledge_articles(tenant_id, knowledge_base_id, status);
CREATE INDEX IF NOT EXISTS idx_kb_articles_valid_to ON knowledge_articles(tenant_id, valid_to) WHERE valid_to IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_kb_articles_featured ON knowledge_articles(tenant_id, is_featured) WHERE is_featured;

CREATE OR REPLACE FUNCTION ensure_default_knowledge_base()
RETURNS uuid AS $$
DECLARE
  base_id uuid;
BEGIN
  SELECT id INTO base_id
  FROM knowledge_bases
  WHERE tenant_id = current_tenant_id() AND name = 'Knowledge'
  LIMIT 1;
  IF base_id IS NULL THEN
    INSERT INTO knowledge_bases (tenant_id, name, description)
    VALUES (current_tenant_id(), 'Knowledge', 'Default knowledge base')
    RETURNING id INTO base_id;
  END IF;
  RETURN base_id;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION assign_default_knowledge_base()
RETURNS trigger AS $$
BEGIN
  IF NEW.knowledge_base_id IS NULL THEN
    NEW.knowledge_base_id := ensure_default_knowledge_base();
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_knowledge_categories_default_base ON knowledge_categories;
CREATE TRIGGER trg_knowledge_categories_default_base
  BEFORE INSERT ON knowledge_categories
  FOR EACH ROW EXECUTE FUNCTION assign_default_knowledge_base();

DROP TRIGGER IF EXISTS trg_knowledge_articles_default_base ON knowledge_articles;
CREATE TRIGGER trg_knowledge_articles_default_base
  BEFORE INSERT ON knowledge_articles
  FOR EACH ROW EXECUTE FUNCTION assign_default_knowledge_base();

DROP TRIGGER IF EXISTS trg_knowledge_bases_updated_at ON knowledge_bases;
CREATE TRIGGER trg_knowledge_bases_updated_at
  BEFORE UPDATE ON knowledge_bases
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

DROP TRIGGER IF EXISTS trg_knowledge_gaps_updated_at ON knowledge_gaps;
CREATE TRIGGER trg_knowledge_gaps_updated_at
  BEFORE UPDATE ON knowledge_gaps
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE OR REPLACE FUNCTION sync_is_active_from_status()
RETURNS trigger AS $$
BEGIN
  IF TG_TABLE_NAME = 'changes' THEN
    NEW.is_active := (NEW.status::text <> 'closed');
  ELSIF TG_TABLE_NAME = 'incidents' THEN
    NEW.is_active := (NEW.status::text <> 'closed');
  ELSIF TG_TABLE_NAME = 'configuration_items' THEN
    NEW.is_active := (NEW.status::text <> 'retired');
  ELSIF TG_TABLE_NAME = 'knowledge_articles' THEN
    NEW.is_active := (NEW.status::text NOT IN ('retired', 'outdated'));
  ELSIF TG_TABLE_NAME = 'problem_tasks' THEN
    NEW.is_active := (NEW.status::text <> 'completed');
  ELSIF TG_TABLE_NAME = 'problems' THEN
    NEW.is_active := (NEW.status::text NOT IN ('resolved', 'closed'));
  ELSIF TG_TABLE_NAME = 'request_tasks' THEN
    NEW.is_active := (NEW.status::text NOT IN ('completed', 'skipped', 'rejected', 'cancelled'));
  ELSIF TG_TABLE_NAME = 'requests' THEN
    NEW.is_active := (NEW.status::text NOT IN ('fulfilled', 'cancelled'));
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION knowledge_is_staff() RETURNS boolean AS $$
  SELECT is_system_worker()
    OR current_user_has_role(
      'admin', 'knowledge', 'fulfiller', 'incident_manager',
      'major_incident_manager', 'problem', 'problem_manager'
    );
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION knowledge_base_readable(p_base_id uuid) RETURNS boolean AS $$
  SELECT CASE
    WHEN p_base_id IS NULL THEN knowledge_is_staff()
    WHEN knowledge_is_staff() THEN EXISTS (
      SELECT 1 FROM knowledge_bases kb
      WHERE kb.id = p_base_id AND kb.tenant_id = current_tenant_id()
    )
    ELSE EXISTS (
      SELECT 1
      FROM knowledge_bases kb
      WHERE kb.id = p_base_id
        AND kb.tenant_id = current_tenant_id()
        AND kb.is_active
        AND (
          kb.audience_company_id IS NULL
          OR kb.audience_company_id = (SELECT u.company FROM users u WHERE u.id = current_user_id())
        )
        AND (
          kb.read_group_id IS NULL
          OR EXISTS (
            SELECT 1 FROM assignment_group_members m
            WHERE m.group_id = kb.read_group_id
              AND m.user_id = current_user_id()
          )
        )
    )
  END;
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION knowledge_can_contribute(p_base_id uuid) RETURNS boolean AS $$
  SELECT is_system_worker()
    OR current_user_has_role('admin', 'knowledge')
    OR EXISTS (
      SELECT 1
      FROM knowledge_bases kb
      JOIN assignment_group_members m ON m.group_id = kb.contribute_group_id
      WHERE kb.id = p_base_id
        AND kb.tenant_id = current_tenant_id()
        AND m.user_id = current_user_id()
    );
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION knowledge_article_readable(
  p_article_id uuid,
  p_status kb_status,
  p_valid_to date,
  p_base_id uuid
) RETURNS boolean AS $$
  SELECT CASE
    WHEN knowledge_can_contribute(p_base_id) THEN true
    WHEN EXISTS (
      SELECT 1 FROM knowledge_articles ka
      WHERE ka.id = p_article_id AND ka.author_id = current_user_id()
    ) THEN true
    WHEN EXISTS (
      SELECT 1
      FROM kb_article_approvals ap
      JOIN assignment_group_members m ON m.group_id = ap.assignment_group_id
      WHERE ap.article_id = p_article_id
        AND ap.status = 'pending'
        AND m.user_id = current_user_id()
    ) THEN true
    WHEN p_status::text NOT IN ('published', 'outdated') THEN false
    WHEN p_valid_to IS NOT NULL AND p_valid_to < CURRENT_DATE THEN false
    WHEN knowledge_is_staff() THEN true
    ELSE knowledge_base_readable(p_base_id)
  END;
$$ LANGUAGE sql STABLE;

ALTER TABLE record_links DROP CONSTRAINT IF EXISTS record_links_source_type_check;
ALTER TABLE record_links DROP CONSTRAINT IF EXISTS record_links_target_type_check;
ALTER TABLE record_links
  ADD CONSTRAINT record_links_source_type_check
  CHECK (source_type IN ('incident', 'request', 'problem', 'change', 'configuration_item', 'asset', 'knowledge'));
ALTER TABLE record_links
  ADD CONSTRAINT record_links_target_type_check
  CHECK (target_type IN ('incident', 'request', 'problem', 'change', 'configuration_item', 'asset', 'knowledge'));

ALTER TABLE knowledge_bases ENABLE ROW LEVEL SECURITY;
ALTER TABLE knowledge_bases FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_knowledge_bases ON knowledge_bases;
CREATE POLICY tenant_isolation_knowledge_bases ON knowledge_bases
  FOR ALL USING (tenant_id = current_tenant_id());

ALTER TABLE kb_article_feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE kb_article_feedback FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_kb_article_feedback ON kb_article_feedback;
CREATE POLICY tenant_isolation_kb_article_feedback ON kb_article_feedback
  FOR ALL USING (tenant_id = current_tenant_id());

ALTER TABLE knowledge_search_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE knowledge_search_events FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_knowledge_search_events ON knowledge_search_events;
CREATE POLICY tenant_isolation_knowledge_search_events ON knowledge_search_events
  FOR ALL USING (tenant_id = current_tenant_id());

ALTER TABLE knowledge_gaps ENABLE ROW LEVEL SECURITY;
ALTER TABLE knowledge_gaps FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_knowledge_gaps ON knowledge_gaps;
CREATE POLICY tenant_isolation_knowledge_gaps ON knowledge_gaps
  FOR ALL USING (tenant_id = current_tenant_id());

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nova_runtime') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE knowledge_bases TO nova_runtime;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE kb_article_feedback TO nova_runtime;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE knowledge_search_events TO nova_runtime;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE knowledge_gaps TO nova_runtime;
    GRANT EXECUTE ON FUNCTION ensure_default_knowledge_base() TO nova_runtime;
    GRANT EXECUTE ON FUNCTION knowledge_is_staff() TO nova_runtime;
    GRANT EXECUTE ON FUNCTION knowledge_base_readable(uuid) TO nova_runtime;
    GRANT EXECUTE ON FUNCTION knowledge_can_contribute(uuid) TO nova_runtime;
    GRANT EXECUTE ON FUNCTION knowledge_article_readable(uuid, kb_status, date, uuid) TO nova_runtime;
  END IF;
END
$$;
