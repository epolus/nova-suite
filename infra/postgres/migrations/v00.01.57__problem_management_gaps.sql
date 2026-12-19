-- SPDX-License-Identifier: AGPL-3.0-only
-- Migration v00.01.57: Problem management lifecycle, journal, RCA tasks, KEDB fields.

ALTER TABLE problems
  ADD COLUMN IF NOT EXISTS urgency text NOT NULL DEFAULT 'medium',
  ADD COLUMN IF NOT EXISTS resolution_code text,
  ADD COLUMN IF NOT EXISTS duplicate_of_id uuid REFERENCES problems(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS risk_accepted_reason text,
  ADD COLUMN IF NOT EXISTS confirmed_at timestamptz,
  ADD COLUMN IF NOT EXISTS confirmed_by uuid REFERENCES users(id) ON DELETE SET NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'problems_urgency_check'
  ) THEN
    ALTER TABLE problems
      ADD CONSTRAINT problems_urgency_check CHECK (urgency IN ('low', 'medium', 'high'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'problems_resolution_code_check'
  ) THEN
    ALTER TABLE problems
      ADD CONSTRAINT problems_resolution_code_check
      CHECK (resolution_code IS NULL OR resolution_code IN ('fix_applied', 'risk_accepted', 'duplicate', 'canceled'));
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS idx_problems_duplicate_of ON problems(tenant_id, duplicate_of_id)
  WHERE duplicate_of_id IS NOT NULL;

UPDATE problems p
SET priority = CASE calculate_priority(p.impact, p.urgency)
  WHEN 1 THEN 'critical'
  WHEN 2 THEN 'high'
  WHEN 3 THEN 'medium'
  ELSE 'low'
END
WHERE p.impact IN ('low', 'medium', 'high')
  AND p.urgency IN ('low', 'medium', 'high');

CREATE TABLE IF NOT EXISTS problem_journal (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  problem_id  uuid NOT NULL REFERENCES problems(id) ON DELETE CASCADE,
  author_id   uuid NOT NULL REFERENCES users(id),
  entry_type  text NOT NULL DEFAULT 'work_note'
              CHECK (entry_type IN ('comment', 'work_note', 'state_change', 'assignment')),
  content     text NOT NULL,
  is_customer_visible boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_problem_journal_problem ON problem_journal(tenant_id, problem_id, created_at DESC);

ALTER TABLE problem_tasks
  ADD COLUMN IF NOT EXISTS assignment_group_id uuid REFERENCES assignment_groups(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS cause_notes text,
  ADD COLUMN IF NOT EXISTS workaround text,
  ADD COLUMN IF NOT EXISTS proposed_fix text;

ALTER TABLE problem_tasks DROP CONSTRAINT IF EXISTS problem_tasks_task_type_check;
ALTER TABLE problem_tasks
  ADD CONSTRAINT problem_tasks_task_type_check
  CHECK (task_type IS NULL OR task_type IN ('investigate', 'analyze', 'test', 'document', 'rca', 'general'));

ALTER TABLE known_errors
  ADD COLUMN IF NOT EXISTS root_cause text;

UPDATE known_errors ke
SET root_cause = p.root_cause
FROM problems p
WHERE p.id = ke.problem_id
  AND p.tenant_id = ke.tenant_id
  AND ke.root_cause IS NULL
  AND p.root_cause IS NOT NULL;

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
    NEW.is_active := (NEW.status::text NOT IN ('resolved', 'closed', 'cancelled'));
  ELSIF TG_TABLE_NAME = 'request_tasks' THEN
    NEW.is_active := (NEW.status::text NOT IN ('completed', 'skipped', 'rejected', 'cancelled'));
  ELSIF TG_TABLE_NAME = 'requests' THEN
    NEW.is_active := (NEW.status::text NOT IN ('fulfilled', 'cancelled'));
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

UPDATE problems
SET is_active = (status::text NOT IN ('resolved', 'closed', 'cancelled'));

ALTER TABLE problem_journal ENABLE ROW LEVEL SECURITY;
ALTER TABLE problem_journal FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_problem_journal ON problem_journal;
CREATE POLICY tenant_isolation_problem_journal ON problem_journal
  FOR ALL USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE problem_journal TO nova_runtime;
