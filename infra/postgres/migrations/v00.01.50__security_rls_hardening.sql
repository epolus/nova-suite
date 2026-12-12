-- SPDX-License-Identifier: AGPL-3.0-only
-- Security & RLS hardening (Phase 1):
-- 1. Decouple PostgreSQL system-worker bypass from user-table role names via app.is_system_worker GUC.
-- 2. Prohibit reserved 'system' role name on roles table.
-- 3. Ensure business_calendars, business_hours, and holidays have ENABLE/FORCE RLS + tenant policies (repairing v00.01.04 upgrade gap).
-- 4. Enable read-only self-tenant RLS on tenants and revoke write privileges on tenants / schema_migrations / audit_events UPDATE from nova_runtime.
-- 5. Tighten RLS on users, user_sessions, and audit_events.
-- 6. Drop legacy 1-argument SECURITY DEFINER lookup_user_for_login(text) and lookup_user_for_sso(text).
-- 7. Add locked_until column on users for time-bounded brute-force lockouts.

-- 1. Dedicated GUC for trusted internal workers (never derived from user_roles)
CREATE OR REPLACE FUNCTION is_system_worker() RETURNS boolean AS $$
  SELECT COALESCE(current_setting('app.is_system_worker', true), '') = 'true';
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION current_user_has_role(VARIADIC p_roles text[]) RETURNS boolean AS $$
  SELECT (array_remove(current_user_roles(), 'system') && array_remove(p_roles, 'system'))
      OR ('system' = ANY(p_roles) AND is_system_worker());
$$ LANGUAGE sql STABLE;

-- 2. Forbid reserved 'system' role in roles table
DELETE FROM roles WHERE lower(trim(name)) = 'system';
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_roles_not_reserved_system'
      AND conrelid = 'roles'::regclass
  ) THEN
    ALTER TABLE roles
      ADD CONSTRAINT chk_roles_not_reserved_system
      CHECK (lower(trim(name)) <> 'system');
  END IF;
END
$$;

-- 3. Update workflow_start_jobs policy to use is_system_worker() explicitly
DROP POLICY IF EXISTS workflow_start_jobs_tenant_or_system_policy ON workflow_start_jobs;
CREATE POLICY workflow_start_jobs_tenant_or_system_policy ON workflow_start_jobs
  FOR ALL
  USING (tenant_id = current_tenant_id() OR is_system_worker())
  WITH CHECK (tenant_id = current_tenant_id() OR is_system_worker());

-- 4. Repair missing RLS on business_calendars, business_hours, holidays (from v00.01.04)
ALTER TABLE business_calendars ENABLE ROW LEVEL SECURITY;
ALTER TABLE business_calendars FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_business_calendars ON business_calendars;
CREATE POLICY tenant_isolation_business_calendars ON business_calendars
  FOR ALL
  USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

ALTER TABLE business_hours ENABLE ROW LEVEL SECURITY;
ALTER TABLE business_hours FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_business_hours ON business_hours;
CREATE POLICY tenant_isolation_business_hours ON business_hours
  FOR ALL
  USING (
    calendar_id IN (
      SELECT id FROM business_calendars WHERE tenant_id = current_tenant_id()
    )
  )
  WITH CHECK (
    calendar_id IN (
      SELECT id FROM business_calendars WHERE tenant_id = current_tenant_id()
    )
  );

ALTER TABLE holidays ENABLE ROW LEVEL SECURITY;
ALTER TABLE holidays FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_holidays ON holidays;
CREATE POLICY tenant_isolation_holidays ON holidays
  FOR ALL
  USING (
    calendar_id IN (
      SELECT id FROM business_calendars WHERE tenant_id = current_tenant_id()
    )
  )
  WITH CHECK (
    calendar_id IN (
      SELECT id FROM business_calendars WHERE tenant_id = current_tenant_id()
    )
  );

-- 5. Enable RLS on tenants (read-only self-tenant or system worker)
ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenants FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_tenants_select ON tenants;
CREATE POLICY tenant_isolation_tenants_select ON tenants
  FOR SELECT
  USING (id = current_tenant_id() OR is_system_worker());

-- 6. Tighten RLS on users, user_sessions, and audit_events
DROP POLICY IF EXISTS tenant_isolation_users ON users;
DROP POLICY IF EXISTS tenant_isolation_users_select ON users;
DROP POLICY IF EXISTS tenant_isolation_users_insert ON users;
DROP POLICY IF EXISTS tenant_isolation_users_update ON users;
DROP POLICY IF EXISTS tenant_isolation_users_delete ON users;
CREATE POLICY tenant_isolation_users_select ON users
  FOR SELECT
  USING (tenant_id = current_tenant_id());
CREATE POLICY tenant_isolation_users_insert ON users
  FOR INSERT
  WITH CHECK (tenant_id = current_tenant_id() AND current_user_has_role('admin', 'system'));
CREATE POLICY tenant_isolation_users_update ON users
  FOR UPDATE
  USING (tenant_id = current_tenant_id() AND (id = current_user_id() OR current_user_has_role('admin', 'system')))
  WITH CHECK (tenant_id = current_tenant_id() AND (id = current_user_id() OR current_user_has_role('admin', 'system')));
CREATE POLICY tenant_isolation_users_delete ON users
  FOR DELETE
  USING (tenant_id = current_tenant_id() AND current_user_has_role('admin', 'system'));

DROP POLICY IF EXISTS tenant_isolation_user_sessions ON user_sessions;
CREATE POLICY tenant_isolation_user_sessions ON user_sessions
  FOR ALL
  USING (
    tenant_id = current_tenant_id()
    AND (user_id = current_user_id() OR current_user_has_role('admin', 'system'))
  )
  WITH CHECK (
    tenant_id = current_tenant_id()
    AND (user_id = current_user_id() OR current_user_has_role('admin', 'system'))
  );

DROP POLICY IF EXISTS tenant_isolation_audit_events ON audit_events;
DROP POLICY IF EXISTS tenant_isolation_audit_events_select ON audit_events;
DROP POLICY IF EXISTS tenant_isolation_audit_events_insert ON audit_events;
DROP POLICY IF EXISTS tenant_isolation_audit_events_delete ON audit_events;
CREATE POLICY tenant_isolation_audit_events_select ON audit_events
  FOR SELECT
  USING (tenant_id = current_tenant_id() AND current_user_has_role('admin', 'system'));
CREATE POLICY tenant_isolation_audit_events_insert ON audit_events
  FOR INSERT
  WITH CHECK (tenant_id = current_tenant_id());
CREATE POLICY tenant_isolation_audit_events_delete ON audit_events
  FOR DELETE
  USING (tenant_id = current_tenant_id() AND is_system_worker());

-- 7. Revoke excessive table privileges from nova_runtime (if role exists)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nova_runtime') THEN
    REVOKE INSERT, UPDATE, DELETE ON TABLE tenants FROM nova_runtime;
    REVOKE INSERT, UPDATE, DELETE ON TABLE schema_migrations FROM nova_runtime;
    REVOKE UPDATE ON TABLE audit_events FROM nova_runtime;
  END IF;
END
$$;

-- 8. Drop legacy 1-argument cross-tenant SECURITY DEFINER lookup helpers
DROP FUNCTION IF EXISTS lookup_user_for_login(text);
DROP FUNCTION IF EXISTS lookup_user_for_sso(text);

-- 9. Time-bounded lockout support on users + updated lookup_user_for_login
ALTER TABLE users ADD COLUMN IF NOT EXISTS locked_until timestamptz;

CREATE OR REPLACE FUNCTION lookup_user_for_login(p_email text, p_tenant_id uuid)
RETURNS TABLE (
  id uuid,
  tenant_id uuid,
  email text,
  password_hash text,
  display_name text,
  time_format text,
  date_format text,
  is_active boolean,
  locked_out boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT u.id, u.tenant_id, u.email, u.password_hash, u.display_name,
         u.time_format, u.date_format, u.is_active,
         (u.locked_out AND (u.locked_until IS NULL OR u.locked_until > now())) AS locked_out
  FROM users u
  WHERE lower(u.email) = lower(p_email)
    AND u.tenant_id = p_tenant_id
  ORDER BY u.created_at
  LIMIT 1;
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nova_runtime') THEN
    REVOKE ALL ON FUNCTION lookup_user_for_login(text, uuid) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION lookup_user_for_login(text, uuid) TO nova_runtime;
  END IF;
END
$$;
