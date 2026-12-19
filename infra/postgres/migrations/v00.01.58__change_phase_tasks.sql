-- SPDX-License-Identifier: AGPL-3.0-only
-- Migration v00.01.58: Change tasks per phase, stamped from standard-change templates.

CREATE SEQUENCE IF NOT EXISTS change_task_number_seq START 1;

CREATE TABLE IF NOT EXISTS standard_change_task_templates (
  id                   uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id            uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  standard_change_id   uuid NOT NULL REFERENCES standard_changes(id) ON DELETE CASCADE,
  phase                text NOT NULL
                       CHECK (phase IN ('assessment', 'planning', 'implementation', 'review')),
  title                text NOT NULL,
  description          text,
  sort_order           integer NOT NULL DEFAULT 0,
  assignment_group_id  uuid REFERENCES assignment_groups(id) ON DELETE SET NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_standard_change_task_templates_template
  ON standard_change_task_templates(tenant_id, standard_change_id, phase, sort_order);

CREATE TABLE IF NOT EXISTS change_tasks (
  id                   uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id            uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  change_id            uuid NOT NULL REFERENCES changes(id) ON DELETE CASCADE,
  number               text NOT NULL,
  phase                text NOT NULL
                       CHECK (phase IN ('assessment', 'planning', 'implementation', 'review')),
  title                text NOT NULL,
  description          text,
  status               text NOT NULL DEFAULT 'pending'
                       CHECK (status IN ('pending', 'open', 'in_progress', 'closed', 'cancelled')),
  sort_order           integer NOT NULL DEFAULT 0,
  assignment_group_id  uuid REFERENCES assignment_groups(id) ON DELETE SET NULL,
  assigned_to          uuid REFERENCES users(id) ON DELETE SET NULL,
  close_notes          text,
  completed_at         timestamptz,
  source               text NOT NULL DEFAULT 'manual'
                       CHECK (source IN ('template', 'manual')),
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, number)
);

CREATE INDEX IF NOT EXISTS idx_change_tasks_change
  ON change_tasks(tenant_id, change_id, phase, sort_order);
CREATE INDEX IF NOT EXISTS idx_change_tasks_assigned_to
  ON change_tasks(tenant_id, assigned_to, status);

DROP TRIGGER IF EXISTS trg_standard_change_task_templates_updated_at ON standard_change_task_templates;
CREATE TRIGGER trg_standard_change_task_templates_updated_at
  BEFORE UPDATE ON standard_change_task_templates
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

DROP TRIGGER IF EXISTS trg_change_tasks_updated_at ON change_tasks;
CREATE TRIGGER trg_change_tasks_updated_at
  BEFORE UPDATE ON change_tasks
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

ALTER TABLE standard_change_task_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE standard_change_task_templates FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_standard_change_task_templates ON standard_change_task_templates;
CREATE POLICY tenant_isolation_standard_change_task_templates ON standard_change_task_templates
  FOR ALL USING (tenant_id = current_tenant_id());

ALTER TABLE change_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE change_tasks FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_change_tasks ON change_tasks;
CREATE POLICY tenant_isolation_change_tasks ON change_tasks
  FOR ALL USING (
    tenant_id = current_tenant_id()
    AND EXISTS (
      SELECT 1
      FROM changes c
      WHERE c.id = change_tasks.change_id
        AND c.tenant_id = current_tenant_id()
    )
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE standard_change_task_templates TO nova_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE change_tasks TO nova_runtime;
GRANT USAGE, SELECT ON SEQUENCE change_task_number_seq TO nova_runtime;
