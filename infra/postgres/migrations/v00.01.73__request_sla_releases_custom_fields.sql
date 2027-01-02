-- SPDX-License-Identifier: AGPL-3.0-only
-- Request and request-task SLA clocks, release environments and links,
-- and custom fields for problem, request, release, and configuration item.

ALTER TABLE requests
  ADD COLUMN IF NOT EXISTS sla_definition_id uuid REFERENCES sla_definitions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS sla_due_at timestamptz,
  ADD COLUMN IF NOT EXISTS sla_breached boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS response_due_at timestamptz,
  ADD COLUMN IF NOT EXISTS response_breached boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS responded_at timestamptz,
  ADD COLUMN IF NOT EXISTS sla_paused_at timestamptz,
  ADD COLUMN IF NOT EXISTS sla_paused_ms bigint NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_requests_sla
  ON requests(tenant_id, sla_breached, sla_due_at);
CREATE INDEX IF NOT EXISTS idx_requests_sla_definition
  ON requests(sla_definition_id)
  WHERE sla_definition_id IS NOT NULL;

ALTER TABLE request_tasks
  ADD COLUMN IF NOT EXISTS sla_hours integer,
  ADD COLUMN IF NOT EXISTS sla_definition_id uuid REFERENCES sla_definitions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS sla_due_at timestamptz,
  ADD COLUMN IF NOT EXISTS sla_breached boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_request_tasks_sla
  ON request_tasks(tenant_id, sla_breached, sla_due_at)
  WHERE sla_due_at IS NOT NULL;

-- Backfill open request clocks from catalog SLA hours when no definition is stored yet.
UPDATE requests r
   SET sla_due_at = r.created_at + make_interval(hours => GREATEST(COALESCE(si.sla_hours, 72), 1)),
       sla_paused_at = CASE
         WHEN r.status = 'pending_approval' THEN COALESCE(r.sla_paused_at, r.created_at)
         ELSE r.sla_paused_at
       END,
       responded_at = CASE
         WHEN r.status IN ('in_progress', 'approved', 'fulfilled') THEN COALESCE(r.responded_at, r.updated_at)
         ELSE r.responded_at
       END
  FROM service_items si
 WHERE si.id = r.service_item_id
   AND r.sla_due_at IS NULL
   AND r.status NOT IN ('fulfilled', 'cancelled', 'rejected');

ALTER TABLE releases
  DROP CONSTRAINT IF EXISTS releases_status_check,
  DROP CONSTRAINT IF EXISTS releases_release_type_check,
  DROP CONSTRAINT IF EXISTS releases_risk_level_check;

ALTER TABLE releases
  ADD CONSTRAINT releases_status_check
    CHECK (status IN ('planned', 'in_progress', 'deployed', 'cancelled')),
  ADD CONSTRAINT releases_release_type_check
    CHECK (release_type IN ('major', 'minor', 'emergency')),
  ADD CONSTRAINT releases_risk_level_check
    CHECK (risk_level IN ('low', 'medium', 'high'));

CREATE TABLE IF NOT EXISTS release_changes (
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  release_id  uuid NOT NULL REFERENCES releases(id) ON DELETE CASCADE,
  change_id   uuid NOT NULL REFERENCES changes(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (release_id, change_id)
);
CREATE INDEX IF NOT EXISTS idx_release_changes_change
  ON release_changes(tenant_id, change_id);

CREATE TABLE IF NOT EXISTS release_cis (
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  release_id  uuid NOT NULL REFERENCES releases(id) ON DELETE CASCADE,
  ci_id       uuid NOT NULL REFERENCES configuration_items(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (release_id, ci_id)
);
CREATE INDEX IF NOT EXISTS idx_release_cis_ci
  ON release_cis(tenant_id, ci_id);

CREATE TABLE IF NOT EXISTS release_environments (
  id           uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  release_id   uuid NOT NULL REFERENCES releases(id) ON DELETE CASCADE,
  name         text NOT NULL,
  status       text NOT NULL DEFAULT 'planned'
               CHECK (status IN ('planned', 'in_progress', 'deployed', 'failed', 'rolled_back')),
  deployed_at  timestamptz,
  notes        text,
  sort_order   integer NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (release_id, name)
);
CREATE INDEX IF NOT EXISTS idx_release_environments_release
  ON release_environments(tenant_id, release_id, sort_order);

DROP TRIGGER IF EXISTS trg_release_environments_updated_at ON release_environments;
CREATE TRIGGER trg_release_environments_updated_at
  BEFORE UPDATE ON release_environments
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

INSERT INTO release_changes (tenant_id, release_id, change_id)
SELECT tenant_id, id, change_id
  FROM releases
 WHERE change_id IS NOT NULL
ON CONFLICT DO NOTHING;

ALTER TABLE release_changes ENABLE ROW LEVEL SECURITY;
ALTER TABLE release_changes FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_release_changes ON release_changes;
CREATE POLICY tenant_isolation_release_changes ON release_changes
  FOR ALL USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

ALTER TABLE release_cis ENABLE ROW LEVEL SECURITY;
ALTER TABLE release_cis FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_release_cis ON release_cis;
CREATE POLICY tenant_isolation_release_cis ON release_cis
  FOR ALL USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

ALTER TABLE release_environments ENABLE ROW LEVEL SECURITY;
ALTER TABLE release_environments FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_release_environments ON release_environments;
CREATE POLICY tenant_isolation_release_environments ON release_environments
  FOR ALL USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON release_changes TO nova_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON release_cis TO nova_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON release_environments TO nova_runtime;

ALTER TABLE field_definitions DROP CONSTRAINT IF EXISTS field_definitions_entity_type_check;
ALTER TABLE field_values DROP CONSTRAINT IF EXISTS field_values_entity_type_check;

ALTER TABLE field_definitions
  ADD CONSTRAINT field_definitions_entity_type_check
  CHECK (entity_type IN (
    'incident', 'change', 'asset', 'problem', 'request', 'release', 'configuration_item'
  ));
ALTER TABLE field_values
  ADD CONSTRAINT field_values_entity_type_check
  CHECK (entity_type IN (
    'incident', 'change', 'asset', 'problem', 'request', 'release', 'configuration_item'
  ));

INSERT INTO sla_definitions (
  tenant_id, name, description, process_type, resolution_hours, response_hours,
  auto_close_days, warning_pct, on_warning, on_breach, sort_order
)
SELECT t.id, 'Standard request', 'Default catalog request SLA', 'request', 72, 8, 7, 80,
       '["notify_assignee"]'::jsonb, '["notify_assignee"]'::jsonb, 60
  FROM tenants t
 WHERE NOT EXISTS (
   SELECT 1 FROM sla_definitions sd
    WHERE sd.tenant_id = t.id AND sd.process_type = 'request'
 );

INSERT INTO sla_definitions (
  tenant_id, name, description, process_type, resolution_hours, response_hours,
  auto_close_days, warning_pct, on_warning, on_breach, sort_order
)
SELECT t.id, 'Standard request task', 'Default fulfillment task SLA', 'task', 24, 4, 7, 80,
       '["notify_assignee"]'::jsonb, '["notify_assignee"]'::jsonb, 65
  FROM tenants t
 WHERE NOT EXISTS (
   SELECT 1 FROM sla_definitions sd
    WHERE sd.tenant_id = t.id AND sd.process_type = 'task'
 );

UPDATE requests r
   SET sla_definition_id = sd.id,
       response_due_at = COALESCE(
         r.response_due_at,
         CASE
           WHEN sd.response_hours IS NOT NULL
             THEN r.created_at + make_interval(hours => GREATEST(sd.response_hours, 1))
           ELSE r.response_due_at
         END
       )
  FROM sla_definitions sd
 WHERE r.sla_definition_id IS NULL
   AND r.sla_due_at IS NOT NULL
   AND sd.tenant_id = r.tenant_id
   AND sd.process_type = 'request'
   AND sd.is_active = true
   AND sd.condition_priority IS NULL
   AND sd.condition_impact IS NULL
   AND sd.condition_urgency IS NULL
   AND sd.condition_category IS NULL
   AND sd.condition_category_id IS NULL
   AND sd.condition_service_id IS NULL;

UPDATE request_tasks rt
   SET sla_hours = COALESCE(rt.sla_hours, ct.sla_hours)
  FROM catalog_tasks ct
 WHERE rt.catalog_task_id = ct.id
   AND rt.sla_hours IS NULL;

UPDATE request_tasks rt
   SET sla_definition_id = COALESCE(rt.sla_definition_id, sd.id),
       sla_due_at = COALESCE(
         rt.sla_due_at,
         COALESCE(rt.started_at, rt.created_at) + make_interval(hours => GREATEST(COALESCE(rt.sla_hours, sd.resolution_hours, 24), 1))
       )
  FROM sla_definitions sd
 WHERE rt.status = 'in_progress'
   AND sd.tenant_id = rt.tenant_id
   AND sd.process_type = 'task'
   AND sd.is_active = true
   AND sd.condition_priority IS NULL
   AND sd.condition_impact IS NULL
   AND sd.condition_urgency IS NULL
   AND sd.condition_category IS NULL
   AND sd.condition_category_id IS NULL
   AND sd.condition_service_id IS NULL;
