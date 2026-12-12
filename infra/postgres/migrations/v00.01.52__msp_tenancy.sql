-- SPDX-License-Identifier: AGPL-3.0-only
-- Migration v00.01.52: MSP tenant lifecycle, host resolution, and provider settings.

ALTER TABLE tenants ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active';
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS host text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'tenants_status_check'
  ) THEN
    ALTER TABLE tenants
      ADD CONSTRAINT tenants_status_check
      CHECK (status IN ('active', 'suspended', 'offboarded'));
  END IF;
END
$$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_tenants_host ON tenants (host) WHERE host IS NOT NULL;

CREATE TABLE IF NOT EXISTS tenant_provider_settings (
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('oidc', 'smtp', 'ai')),
  config      jsonb NOT NULL DEFAULT '{}',
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, kind)
);

ALTER TABLE tenant_provider_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_provider_settings FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_provider_settings_select ON tenant_provider_settings;
CREATE POLICY tenant_provider_settings_select ON tenant_provider_settings
  FOR SELECT
  USING (tenant_id = current_tenant_id());
DROP POLICY IF EXISTS tenant_provider_settings_write ON tenant_provider_settings;
CREATE POLICY tenant_provider_settings_write ON tenant_provider_settings
  FOR ALL
  USING (tenant_id = current_tenant_id() AND current_user_has_role('admin', 'platform_admin'))
  WITH CHECK (tenant_id = current_tenant_id() AND current_user_has_role('admin', 'platform_admin'));

ALTER TABLE tenant_credentials ADD COLUMN IF NOT EXISTS key_version integer NOT NULL DEFAULT 1;

CREATE OR REPLACE FUNCTION lookup_tenant_by_slug(p_slug text)
RETURNS TABLE (id uuid, status text, slug text, host text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT t.id, t.status, t.slug, t.host
  FROM tenants t
  WHERE lower(t.slug) = lower(p_slug)
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION lookup_tenant_by_host(p_host text)
RETURNS TABLE (id uuid, status text, slug text, host text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT t.id, t.status, t.slug, t.host
  FROM tenants t
  WHERE t.host IS NOT NULL AND lower(t.host) = lower(p_host)
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION lookup_tenant_status(p_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT status FROM tenants WHERE id = p_id
$$;

CREATE OR REPLACE FUNCTION platform_list_tenants()
RETURNS TABLE (id uuid, name text, slug text, status text, host text, created_at timestamptz)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT current_user_has_role('platform_admin') THEN
    RAISE EXCEPTION 'platform_admin required';
  END IF;
  RETURN QUERY
    SELECT t.id, t.name, t.slug, t.status, t.host, t.created_at
    FROM tenants t
    ORDER BY t.name;
END;
$$;

CREATE OR REPLACE FUNCTION platform_provision_tenant(p_name text, p_slug text, p_host text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  created uuid;
BEGIN
  IF NOT current_user_has_role('platform_admin') THEN
    RAISE EXCEPTION 'platform_admin required';
  END IF;
  INSERT INTO tenants (name, slug, host, status)
  VALUES (p_name, lower(p_slug), NULLIF(lower(p_host), ''), 'active')
  RETURNING id INTO created;
  RETURN created;
END;
$$;

CREATE OR REPLACE FUNCTION platform_set_tenant_status(p_id uuid, p_status text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT current_user_has_role('platform_admin') THEN
    RAISE EXCEPTION 'platform_admin required';
  END IF;
  IF p_status NOT IN ('active', 'suspended', 'offboarded') THEN
    RAISE EXCEPTION 'invalid tenant status';
  END IF;
  UPDATE tenants SET status = p_status, updated_at = now() WHERE id = p_id;
END;
$$;

REVOKE ALL ON FUNCTION lookup_tenant_by_slug(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION lookup_tenant_by_host(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION lookup_tenant_status(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION platform_list_tenants() FROM PUBLIC;
REVOKE ALL ON FUNCTION platform_provision_tenant(text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION platform_set_tenant_status(uuid, text) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nova_runtime') THEN
    GRANT EXECUTE ON FUNCTION lookup_tenant_by_slug(text) TO nova_runtime;
    GRANT EXECUTE ON FUNCTION lookup_tenant_by_host(text) TO nova_runtime;
    GRANT EXECUTE ON FUNCTION lookup_tenant_status(uuid) TO nova_runtime;
    GRANT EXECUTE ON FUNCTION platform_list_tenants() TO nova_runtime;
    GRANT EXECUTE ON FUNCTION platform_provision_tenant(text, text, text) TO nova_runtime;
    GRANT EXECUTE ON FUNCTION platform_set_tenant_status(uuid, text) TO nova_runtime;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE tenant_provider_settings TO nova_runtime;
  END IF;
END
$$;
