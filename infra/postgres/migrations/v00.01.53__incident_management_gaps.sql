-- SPDX-License-Identifier: AGPL-3.0-only
-- Migration v00.01.53: Incident management gaps
-- State integrity helpers, initiation channel, company/parent/watchers/tasks,
-- assignment rules, templates, SLA category_id, MI triggers, restricted tickets.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'incident_opened_via_enum') THEN
    CREATE TYPE incident_opened_via_enum AS ENUM (
      'ess', 'walk_in', 'phone', 'email', 'chat', 'monitoring', 'catalog', 'api', 'import'
    );
  END IF;
END
$$;

ALTER TABLE incidents ADD COLUMN IF NOT EXISTS opened_via incident_opened_via_enum;
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS company_id uuid REFERENCES companies(id) ON DELETE SET NULL;
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS location_id uuid REFERENCES locations(id) ON DELETE SET NULL;
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS parent_incident_id uuid REFERENCES incidents(id) ON DELETE SET NULL;
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS duplicate_of_id uuid REFERENCES incidents(id) ON DELETE SET NULL;
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS restricted boolean NOT NULL DEFAULT false;
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS reopen_count integer NOT NULL DEFAULT 0;
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS last_reopened_at timestamptz;
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS last_reopened_by uuid REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS resolved_by uuid REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS strike_count integer NOT NULL DEFAULT 0;
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS last_strike_at timestamptz;
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS caused_by_change_id uuid REFERENCES changes(id) ON DELETE SET NULL;
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS related_change_id uuid REFERENCES changes(id) ON DELETE SET NULL;
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS knowledge_article_id uuid REFERENCES knowledge_articles(id) ON DELETE SET NULL;
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS inactivity_notified_at timestamptz;
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS ola_response_breached boolean NOT NULL DEFAULT false;
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS ola_resolution_breached boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_incidents_opened_via ON incidents(tenant_id, opened_via);
CREATE INDEX IF NOT EXISTS idx_incidents_company ON incidents(tenant_id, company_id);
CREATE INDEX IF NOT EXISTS idx_incidents_parent ON incidents(tenant_id, parent_incident_id);
CREATE INDEX IF NOT EXISTS idx_incidents_caller ON incidents(tenant_id, caller_id);
CREATE INDEX IF NOT EXISTS idx_incidents_restricted ON incidents(tenant_id, restricted);

ALTER TABLE sla_definitions ADD COLUMN IF NOT EXISTS condition_category_id uuid REFERENCES incident_categories(id) ON DELETE SET NULL;
ALTER TABLE services ADD COLUMN IF NOT EXISTS assignment_group_id uuid REFERENCES assignment_groups(id) ON DELETE SET NULL;
ALTER TABLE service_items ADD COLUMN IF NOT EXISTS creates_incident boolean NOT NULL DEFAULT false;
ALTER TABLE service_items ADD COLUMN IF NOT EXISTS incident_template_id uuid;

CREATE TABLE IF NOT EXISTS incident_watchers (
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  incident_id uuid NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  list_type   text NOT NULL CHECK (list_type IN ('watch', 'work_notes')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (incident_id, user_id, list_type)
);
CREATE INDEX IF NOT EXISTS idx_incident_watchers_user ON incident_watchers(tenant_id, user_id);

CREATE TABLE IF NOT EXISTS incident_affected_cis (
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  incident_id uuid NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  ci_id       uuid NOT NULL REFERENCES configuration_items(id) ON DELETE CASCADE,
  role        text NOT NULL DEFAULT 'affected' CHECK (role IN ('affected', 'impacted')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (incident_id, ci_id, role)
);

CREATE SEQUENCE IF NOT EXISTS incident_task_number_seq START 1000;

CREATE TABLE IF NOT EXISTS incident_tasks (
  id                   uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id            uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  incident_id          uuid NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  number               text NOT NULL,
  title                text NOT NULL,
  description          text,
  status               text NOT NULL DEFAULT 'pending'
                       CHECK (status IN ('pending', 'in_progress', 'completed', 'cancelled', 'closed_incomplete', 'closed_skipped')),
  priority             integer NOT NULL DEFAULT 3 CHECK (priority BETWEEN 1 AND 5),
  assignment_group_id  uuid REFERENCES assignment_groups(id) ON DELETE SET NULL,
  assigned_to          uuid REFERENCES users(id) ON DELETE SET NULL,
  configuration_item_id uuid REFERENCES configuration_items(id) ON DELETE SET NULL,
  created_by           uuid REFERENCES users(id) ON DELETE SET NULL,
  completed_at         timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, number)
);
CREATE INDEX IF NOT EXISTS idx_incident_tasks_incident ON incident_tasks(tenant_id, incident_id, status);

CREATE TABLE IF NOT EXISTS incident_assignment_rules (
  id                   uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id            uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name                 text NOT NULL,
  sort_order           integer NOT NULL DEFAULT 100,
  is_active            boolean NOT NULL DEFAULT true,
  condition_category_id uuid REFERENCES incident_categories(id) ON DELETE SET NULL,
  condition_service_id uuid REFERENCES services(id) ON DELETE SET NULL,
  condition_ci_id      uuid REFERENCES configuration_items(id) ON DELETE SET NULL,
  condition_company_id uuid REFERENCES companies(id) ON DELETE SET NULL,
  condition_priority   integer CHECK (condition_priority BETWEEN 1 AND 5),
  condition_opened_via incident_opened_via_enum,
  assignment_group_id  uuid NOT NULL REFERENCES assignment_groups(id) ON DELETE CASCADE,
  assigned_to          uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_incident_assignment_rules_tenant ON incident_assignment_rules(tenant_id, is_active, sort_order);

CREATE TABLE IF NOT EXISTS incident_templates (
  id                   uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id            uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name                 text NOT NULL,
  is_active            boolean NOT NULL DEFAULT true,
  title                text,
  description          text,
  impact               text CHECK (impact IN ('low', 'medium', 'high')),
  urgency              text CHECK (urgency IN ('low', 'medium', 'high')),
  category_id          uuid REFERENCES incident_categories(id) ON DELETE SET NULL,
  service_id           uuid REFERENCES services(id) ON DELETE SET NULL,
  configuration_item_id uuid REFERENCES configuration_items(id) ON DELETE SET NULL,
  assignment_group_id  uuid REFERENCES assignment_groups(id) ON DELETE SET NULL,
  opened_via           incident_opened_via_enum,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, name)
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'service_items_incident_template_id_fkey'
  ) THEN
    ALTER TABLE service_items
      ADD CONSTRAINT service_items_incident_template_id_fkey
      FOREIGN KEY (incident_template_id) REFERENCES incident_templates(id) ON DELETE SET NULL;
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS incident_settings (
  tenant_id              uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  strike_count           integer NOT NULL DEFAULT 3 CHECK (strike_count BETWEEN 0 AND 20),
  strike_wait_days       integer NOT NULL DEFAULT 1 CHECK (strike_wait_days BETWEEN 1 AND 30),
  inactivity_hours       integer NOT NULL DEFAULT 48 CHECK (inactivity_hours BETWEEN 0 AND 720),
  auto_close_days        integer NOT NULL DEFAULT 7 CHECK (auto_close_days BETWEEN 0 AND 365),
  updated_at             timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS major_incident_trigger_rules (
  id                   uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id            uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name                 text NOT NULL,
  sort_order           integer NOT NULL DEFAULT 100,
  is_active            boolean NOT NULL DEFAULT true,
  condition_priority   integer CHECK (condition_priority BETWEEN 1 AND 5),
  condition_impact     text CHECK (condition_impact IN ('low', 'medium', 'high')),
  condition_service_id uuid REFERENCES services(id) ON DELETE SET NULL,
  min_child_count      integer CHECK (min_child_count IS NULL OR min_child_count >= 0),
  action               text NOT NULL DEFAULT 'propose' CHECK (action IN ('propose', 'promote')),
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS major_incident_comm_plans (
  id                   uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id            uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  major_incident_id    uuid NOT NULL REFERENCES major_incidents(id) ON DELETE CASCADE,
  name                 text NOT NULL,
  audience             text,
  cadence_minutes      integer NOT NULL DEFAULT 30,
  status               text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed', 'cancelled')),
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS major_incident_comm_tasks (
  id                   uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id            uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  plan_id              uuid NOT NULL REFERENCES major_incident_comm_plans(id) ON DELETE CASCADE,
  title                text NOT NULL,
  status               text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'cancelled')),
  due_at               timestamptz,
  sent_at              timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now()
);

-- Backfill initiation channel where the source is obvious.
UPDATE incidents i
SET opened_via = 'email'
WHERE i.opened_via IS NULL
  AND EXISTS (
    SELECT 1 FROM email_messages em
    WHERE em.incident_id = i.id AND em.direction = 'inbound'
  );

UPDATE incidents i
SET opened_via = 'monitoring'
WHERE i.opened_via IS NULL
  AND EXISTS (SELECT 1 FROM alerts a WHERE a.incident_id = i.id);

UPDATE incidents i
SET opened_via = 'catalog'
WHERE i.opened_via IS NULL AND i.request_id IS NOT NULL;

UPDATE incidents i
SET opened_via = 'ess'
WHERE i.opened_via IS NULL
  AND EXISTS (
    SELECT 1
    FROM user_roles ur
    JOIN roles r ON r.id = ur.role_id
    WHERE ur.user_id = i.caller_id
      AND r.name = 'user'
  )
  AND NOT EXISTS (
    SELECT 1
    FROM user_roles ur
    JOIN roles r ON r.id = ur.role_id
    WHERE ur.user_id = i.caller_id
      AND r.name IN ('admin', 'fulfiller')
  );

UPDATE incidents
SET company_id = u.company
FROM users u
WHERE incidents.caller_id = u.id
  AND incidents.company_id IS NULL
  AND u.company IS NOT NULL;

INSERT INTO roles (tenant_id, name, description)
SELECT t.id, 'incident_read', 'Read-only access to incidents'
FROM tenants t
WHERE NOT EXISTS (
  SELECT 1 FROM roles r WHERE r.tenant_id = t.id AND r.name = 'incident_read'
);

INSERT INTO roles (tenant_id, name, description)
SELECT t.id, 'incident_manager', 'Manage incident properties and work incidents'
FROM tenants t
WHERE NOT EXISTS (
  SELECT 1 FROM roles r WHERE r.tenant_id = t.id AND r.name = 'incident_manager'
);

-- RLS
ALTER TABLE incident_watchers ENABLE ROW LEVEL SECURITY;
ALTER TABLE incident_watchers FORCE ROW LEVEL SECURITY;
ALTER TABLE incident_affected_cis ENABLE ROW LEVEL SECURITY;
ALTER TABLE incident_affected_cis FORCE ROW LEVEL SECURITY;
ALTER TABLE incident_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE incident_tasks FORCE ROW LEVEL SECURITY;
ALTER TABLE incident_assignment_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE incident_assignment_rules FORCE ROW LEVEL SECURITY;
ALTER TABLE incident_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE incident_templates FORCE ROW LEVEL SECURITY;
ALTER TABLE incident_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE incident_settings FORCE ROW LEVEL SECURITY;
ALTER TABLE major_incident_trigger_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE major_incident_trigger_rules FORCE ROW LEVEL SECURITY;
ALTER TABLE major_incident_comm_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE major_incident_comm_plans FORCE ROW LEVEL SECURITY;
ALTER TABLE major_incident_comm_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE major_incident_comm_tasks FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_incident_watchers ON incident_watchers;
CREATE POLICY tenant_isolation_incident_watchers ON incident_watchers
  FOR ALL USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

DROP POLICY IF EXISTS tenant_isolation_incident_affected_cis ON incident_affected_cis;
CREATE POLICY tenant_isolation_incident_affected_cis ON incident_affected_cis
  FOR ALL USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

DROP POLICY IF EXISTS tenant_isolation_incident_tasks ON incident_tasks;
CREATE POLICY tenant_isolation_incident_tasks ON incident_tasks
  FOR ALL USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

DROP POLICY IF EXISTS tenant_isolation_incident_assignment_rules ON incident_assignment_rules;
CREATE POLICY tenant_isolation_incident_assignment_rules ON incident_assignment_rules
  FOR ALL USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

DROP POLICY IF EXISTS tenant_isolation_incident_templates ON incident_templates;
CREATE POLICY tenant_isolation_incident_templates ON incident_templates
  FOR ALL USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

DROP POLICY IF EXISTS tenant_isolation_incident_settings ON incident_settings;
CREATE POLICY tenant_isolation_incident_settings ON incident_settings
  FOR ALL USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

DROP POLICY IF EXISTS tenant_isolation_mi_trigger_rules ON major_incident_trigger_rules;
CREATE POLICY tenant_isolation_mi_trigger_rules ON major_incident_trigger_rules
  FOR ALL USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

DROP POLICY IF EXISTS tenant_isolation_mi_comm_plans ON major_incident_comm_plans;
CREATE POLICY tenant_isolation_mi_comm_plans ON major_incident_comm_plans
  FOR ALL USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

DROP POLICY IF EXISTS tenant_isolation_mi_comm_tasks ON major_incident_comm_tasks;
CREATE POLICY tenant_isolation_mi_comm_tasks ON major_incident_comm_tasks
  FOR ALL USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

DROP POLICY IF EXISTS tenant_isolation_incidents ON incidents;
CREATE POLICY tenant_isolation_incidents ON incidents
  FOR ALL USING (
    tenant_id = current_tenant_id()
    AND (
      current_user_has_role('admin', 'system', 'data_manager')
      OR (
        current_user_has_role('fulfiller', 'incident_manager', 'major_incident_manager', 'incident_read')
        AND (
          restricted = false
          OR current_user_has_role('admin', 'incident_manager')
          OR assigned_to = current_user_id()
          OR assignment_group_id IN (
            SELECT group_id FROM assignment_group_members WHERE user_id = current_user_id()
          )
        )
      )
      OR caller_id = current_user_id()
      OR EXISTS (
        SELECT 1 FROM incident_watchers w
        WHERE w.incident_id = incidents.id AND w.user_id = current_user_id()
      )
      OR EXISTS (
        SELECT 1
        FROM incident_journal j
        WHERE j.incident_id = incidents.id
          AND j.author_id = current_user_id()
          AND j.entry_type = 'state_change'
          AND j.content LIKE 'Incident created with priority%'
      )
    )
  );
