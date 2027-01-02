-- SPDX-License-Identifier: AGPL-3.0-only
-- ============================================================
-- NOVA SUITE DATABASE SCHEMA
-- PostgreSQL 18 with multi-tenant support
-- ============================================================

-- EXTENSIONS
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "pg_trgm";
-- Query statistics for admin /system-metrics (requires shared_preload_libraries; see docker-compose postgres service).
-- Managed servers without the library preloaded should still finish bootstrap.
DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_stat_statements;
EXCEPTION
  WHEN OTHERS THEN
    RAISE NOTICE 'pg_stat_statements is unavailable: %', SQLERRM;
END
$$;

-- Grant CREATEDB so Temporal auto-setup can create its databases.
-- This bootstrap role (POSTGRES_USER) is a superuser and MUST NOT be used by
-- nova-engine / nova-worker — see 00-runtime-role.sh and POSTGRES_APP_USER.
ALTER USER current_user CREATEDB;

-- ============================================================
-- SESSION VARIABLES FOR ROW-LEVEL SECURITY
-- ============================================================
-- These GUC variables are set per-connection by the app layer.
CREATE OR REPLACE FUNCTION current_tenant_id() RETURNS uuid AS $$
  SELECT COALESCE(
    NULLIF(current_setting('app.current_tenant_id', true), '')::uuid,
    '00000000-0000-0000-0000-000000000000'::uuid
  );
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION current_user_id() RETURNS uuid AS $$
  SELECT COALESCE(
    NULLIF(current_setting('app.current_user_id', true), '')::uuid,
    '00000000-0000-0000-0000-000000000000'::uuid
  );
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION current_user_roles() RETURNS text[] AS $$
  SELECT COALESCE(
    string_to_array(NULLIF(current_setting('app.current_user_roles', true), ''), ','),
    ARRAY['user']
  );
$$ LANGUAGE sql STABLE;

-- Convenience: check if the current user has any of the given roles
CREATE OR REPLACE FUNCTION is_system_worker() RETURNS boolean AS $$
  SELECT COALESCE(current_setting('app.is_system_worker', true), '') = 'true';
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION current_user_has_role(VARIADIC p_roles text[]) RETURNS boolean AS $$
  SELECT (array_remove(current_user_roles(), 'system') && array_remove(p_roles, 'system'))
      OR ('system' = ANY(p_roles) AND is_system_worker());
$$ LANGUAGE sql STABLE;

-- Helper to set tenant context (called before every request)
CREATE OR REPLACE FUNCTION set_tenant_context(
  p_tenant_id uuid,
  p_user_id uuid,
  p_user_roles text  -- comma-separated role names
) RETURNS void AS $$
BEGIN
  PERFORM set_config('app.current_tenant_id', p_tenant_id::text, false);
  PERFORM set_config('app.current_user_id', p_user_id::text, false);
  PERFORM set_config('app.current_user_roles', p_user_roles, false);
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- TENANTS
-- ============================================================
CREATE TABLE tenants (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  name        text NOT NULL,
  slug        text NOT NULL UNIQUE,
  settings    jsonb NOT NULL DEFAULT '{}',
  status      text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'offboarded')),
  host        text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX uq_tenants_host ON tenants (host) WHERE host IS NOT NULL;
CREATE INDEX idx_tenants_settings_gin ON tenants USING gin (settings);

-- ============================================================
-- DEPARTMENTS
-- ============================================================
CREATE TABLE departments (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  parent_department_id uuid REFERENCES departments(id) ON DELETE SET NULL,
  cost_center_id uuid,
  manager_id  uuid,
  external_id text,
  name        text NOT NULL,
  description text,
  is_active   boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, name)
);

CREATE INDEX idx_departments_tenant ON departments(tenant_id);
CREATE INDEX idx_departments_cost_center ON departments(cost_center_id);
CREATE INDEX idx_departments_manager ON departments(manager_id);
CREATE UNIQUE INDEX uq_departments_tenant_external_id
  ON departments(tenant_id, external_id)
  WHERE external_id IS NOT NULL;

-- ============================================================
-- COST CENTERS
-- ============================================================
CREATE TABLE cost_centers (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  code        text NOT NULL,
  name        text NOT NULL,
  description text,
  responsible_user_id uuid,
  is_active   boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);

CREATE INDEX idx_cost_centers_tenant ON cost_centers(tenant_id);
CREATE INDEX idx_cost_centers_responsible ON cost_centers(responsible_user_id);

ALTER TABLE departments
  ADD CONSTRAINT fk_departments_cost_center
  FOREIGN KEY (cost_center_id) REFERENCES cost_centers(id) ON DELETE SET NULL;

-- ============================================================
-- ROLES
-- ============================================================
CREATE TABLE roles (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name        text NOT NULL CHECK (lower(trim(name)) <> 'system'),
  description text,
  is_active   boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, name)
);

CREATE INDEX idx_roles_tenant ON roles(tenant_id);

-- ============================================================
-- PROCESSES
-- ============================================================
CREATE TABLE processes (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name        text NOT NULL,
  description text,
  is_active   boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, name)
);

CREATE INDEX idx_processes_tenant ON processes(tenant_id);

-- ============================================================
-- USERS
-- ============================================================
CREATE TABLE users (
  id                  uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id           uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id             text,
  email               text NOT NULL,
  password_hash       text NOT NULL,
  first_name          text,
  last_name           text,
  display_name        text NOT NULL,
  title               text,
  phone               text,
  mobile              text,
  location            text NOT NULL DEFAULT 'Zurich',
  timezone            text NOT NULL DEFAULT 'UTC',
  time_format         text NOT NULL DEFAULT '24h'
                      CHECK (time_format IN ('12h', '24h')),
  date_format         text NOT NULL DEFAULT 'DD.MM.YYYY'
                      CHECK (date_format IN ('DD.MM.YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD')),
  employee_type       text NOT NULL DEFAULT 'employee'
                      CHECK (employee_type IN ('employee', 'contractor', 'vendor', 'intern')),
  company             uuid,
  preferred_language  text NOT NULL DEFAULT 'en',
  start_date          date,
  last_working_date   date,
  manager_id          uuid REFERENCES users(id) ON DELETE SET NULL,
  department_id       uuid REFERENCES departments(id) ON DELETE SET NULL,
  cost_center_id      uuid REFERENCES cost_centers(id) ON DELETE SET NULL,
  sso_provider_id     text,
  is_active           boolean NOT NULL DEFAULT true,
  locked_out          boolean NOT NULL DEFAULT false,
  locked_at           timestamptz,
  locked_until        timestamptz,
  lock_reason         text,
  failed_login_count  integer NOT NULL DEFAULT 0,
  last_failed_login_at timestamptz,
  last_login_at       timestamptz,
  vip                 boolean NOT NULL DEFAULT false,
  employee_number     text,
  source              text NOT NULL DEFAULT 'manual',
  ldap_dn             text,
  mfa_enabled         boolean NOT NULL DEFAULT false,
  mfa_secret_enc      bytea,
  mfa_pending_secret_enc bytea,
  mfa_recovery_hashes text[] NOT NULL DEFAULT '{}',
  mfa_enrolled_at     timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, email),
  UNIQUE (tenant_id, user_id),
  CONSTRAINT users_failed_login_count_check CHECK (failed_login_count >= 0),
  CONSTRAINT users_source_check CHECK (source IN ('manual', 'sso', 'import', 'datasource', 'ldap'))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_users_tenant_ldap_dn
  ON users (tenant_id, ldap_dn)
  WHERE ldap_dn IS NOT NULL;

CREATE INDEX idx_users_tenant ON users(tenant_id);
CREATE INDEX idx_users_email ON users(tenant_id, email);
CREATE INDEX idx_users_manager ON users(manager_id);
CREATE INDEX idx_users_department ON users(department_id);
CREATE INDEX idx_users_sso ON users(tenant_id, sso_provider_id) WHERE sso_provider_id IS NOT NULL;
CREATE INDEX idx_users_cost_center ON users(cost_center_id);
CREATE INDEX idx_users_company ON users(company);
CREATE UNIQUE INDEX idx_users_employee_number
  ON users(tenant_id, employee_number)
  WHERE employee_number IS NOT NULL;
CREATE INDEX idx_users_locked_out ON users(tenant_id) WHERE locked_out;

ALTER TABLE cost_centers
  ADD CONSTRAINT fk_cost_centers_responsible
  FOREIGN KEY (responsible_user_id) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE departments
  ADD CONSTRAINT fk_departments_manager
  FOREIGN KEY (manager_id) REFERENCES users(id) ON DELETE SET NULL;

-- ============================================================
-- COMPANIES
-- ============================================================
CREATE TABLE companies (
  id                 uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id          uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name               text NOT NULL,
  code               text,
  website            text,
  phone              text,
  street             text,
  city               text,
  state              text,
  zip                text,
  country            text,
  parent_company_id  uuid REFERENCES companies(id) ON DELETE SET NULL,
  contact_user_id    uuid REFERENCES users(id) ON DELETE SET NULL,
  description        text,
  is_active          boolean NOT NULL DEFAULT true,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, name)
);

CREATE INDEX idx_companies_tenant ON companies(tenant_id);
CREATE INDEX idx_companies_parent ON companies(parent_company_id);
CREATE INDEX idx_companies_contact ON companies(contact_user_id);
CREATE UNIQUE INDEX idx_companies_tenant_code_unique
  ON companies(tenant_id, code)
  WHERE code IS NOT NULL;

ALTER TABLE users
  ADD CONSTRAINT fk_users_company
  FOREIGN KEY (company) REFERENCES companies(id) ON DELETE SET NULL;

-- ============================================================
-- LOCATIONS
-- ============================================================
CREATE TABLE locations (
  id                  uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id           uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name                text NOT NULL,
  code                text NOT NULL,
  source              text NOT NULL DEFAULT 'manual',
  country             text,
  state               text,
  city                text,
  zip                 text,
  street              text,
  parent_location_id  uuid REFERENCES locations(id) ON DELETE SET NULL,
  company_id          uuid REFERENCES companies(id) ON DELETE SET NULL,
  description         text,
  is_active           boolean NOT NULL DEFAULT true,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);

CREATE INDEX idx_locations_tenant ON locations(tenant_id);
CREATE INDEX idx_locations_company ON locations(company_id);
CREATE INDEX idx_locations_parent ON locations(parent_location_id);
CREATE INDEX idx_locations_name ON locations(tenant_id, name);

-- ============================================================
-- USER PREFERENCES
-- ============================================================
CREATE TABLE user_preferences (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  scope       text NOT NULL,
  value       jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, user_id, scope)
);

CREATE INDEX idx_user_preferences_tenant_user ON user_preferences(tenant_id, user_id);
CREATE INDEX idx_user_preferences_scope ON user_preferences(tenant_id, scope);
CREATE INDEX idx_user_preferences_value_gin ON user_preferences USING gin (value);

-- ============================================================
-- USER SESSIONS (access tokens are only valid while their session is live)
-- ============================================================
CREATE TABLE user_sessions (
  id          uuid PRIMARY KEY,
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  auth_method text NOT NULL DEFAULT 'password' CHECK (auth_method IN ('password', 'sso', 'ldap')),
  user_agent  text,
  ip_address  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  revoked_at  timestamptz
);

CREATE INDEX idx_user_sessions_user ON user_sessions(tenant_id, user_id);
CREATE INDEX idx_user_sessions_expires ON user_sessions(expires_at);

-- ============================================================
-- USER DASHBOARDS
-- ============================================================
CREATE TABLE user_dashboards (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name        text NOT NULL CHECK (char_length(trim(name)) > 0 AND char_length(name) <= 80),
  layout      jsonb NOT NULL DEFAULT '{"version":1,"widgets":[]}'::jsonb,
  is_default  boolean NOT NULL DEFAULT false,
  sort_order  integer NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, user_id, name)
);

CREATE UNIQUE INDEX idx_user_dashboards_default
  ON user_dashboards (tenant_id, user_id)
  WHERE is_default = true;

CREATE INDEX idx_user_dashboards_tenant_user ON user_dashboards(tenant_id, user_id);

-- ============================================================
-- USER ROLES
-- ============================================================
CREATE TABLE user_roles (
  id        uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id   uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  granted_at timestamptz NOT NULL DEFAULT now(),
  granted_by uuid REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE (tenant_id, user_id, role_id)
);

CREATE INDEX idx_user_roles_user ON user_roles(user_id);
CREATE INDEX idx_user_roles_role ON user_roles(role_id);
CREATE INDEX idx_user_roles_tenant ON user_roles(tenant_id);

-- ============================================================
-- ASSIGNMENT GROUPS
-- ============================================================
CREATE TABLE assignment_groups (
  id              uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name            text NOT NULL,
  description     text,
  manager_id      uuid REFERENCES users(id) ON DELETE SET NULL,
  cost_center_id  uuid REFERENCES cost_centers(id) ON DELETE SET NULL,
  parent_group_id uuid REFERENCES assignment_groups(id) ON DELETE SET NULL,
  is_active       boolean NOT NULL DEFAULT true,
  ola_response_hours   integer CHECK (ola_response_hours IS NULL OR ola_response_hours BETWEEN 1 AND 8760),
  ola_resolution_hours integer CHECK (ola_resolution_hours IS NULL OR ola_resolution_hours BETWEEN 1 AND 8760),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, name)
);

CREATE INDEX idx_assignment_groups_tenant ON assignment_groups(tenant_id);
CREATE INDEX idx_assignment_groups_manager ON assignment_groups(manager_id);
CREATE INDEX idx_assignment_groups_parent ON assignment_groups(parent_group_id);

-- ============================================================
-- ASSIGNMENT GROUP MEMBERS
-- ============================================================
CREATE TABLE assignment_group_members (
  id        uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  group_id  uuid NOT NULL REFERENCES assignment_groups(id) ON DELETE CASCADE,
  user_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  added_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, group_id, user_id)
);

CREATE INDEX idx_agm_group ON assignment_group_members(group_id);
CREATE INDEX idx_agm_user ON assignment_group_members(user_id);

-- ============================================================
-- ASSIGNMENT GROUP ROLE MAPPINGS
-- ============================================================
CREATE TABLE assignment_group_roles (
  id        uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  group_id  uuid NOT NULL REFERENCES assignment_groups(id) ON DELETE CASCADE,
  role_id   uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  UNIQUE (tenant_id, group_id, role_id)
);

CREATE INDEX idx_agr_group ON assignment_group_roles(group_id);
CREATE INDEX idx_agr_role ON assignment_group_roles(role_id);

-- ============================================================
-- ON-CALL ROTA SHIFTS
-- ============================================================
CREATE TABLE rota_shifts (
  id                   uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id            uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  assignment_group_id  uuid NOT NULL REFERENCES assignment_groups(id) ON DELETE CASCADE,
  user_id              uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  starts_at            timestamptz NOT NULL,
  ends_at              timestamptz NOT NULL,
  notes                text,
  created_by           uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT rota_shifts_range_chk CHECK (ends_at > starts_at)
);

CREATE INDEX idx_rota_shifts_group_window
  ON rota_shifts(tenant_id, assignment_group_id, starts_at, ends_at);
CREATE INDEX idx_rota_shifts_user_window
  ON rota_shifts(tenant_id, user_id, starts_at, ends_at);

-- ============================================================
-- ASSIGNMENT GROUP PROCESSES
-- ============================================================
CREATE TABLE assignment_group_processes (
  id         uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  group_id   uuid NOT NULL REFERENCES assignment_groups(id) ON DELETE CASCADE,
  process_id uuid NOT NULL REFERENCES processes(id) ON DELETE CASCADE,
  UNIQUE (tenant_id, group_id, process_id)
);

CREATE INDEX idx_agp_group ON assignment_group_processes(group_id);
CREATE INDEX idx_agp_process ON assignment_group_processes(process_id);

-- ============================================================
-- SERVICE CATALOG CATEGORIES
-- ============================================================
CREATE TABLE service_categories (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  external_key text,
  name        text NOT NULL,
  description text,
  icon        text DEFAULT 'folder',
  sort_order  integer NOT NULL DEFAULT 0,
  is_active   boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_service_categories_tenant ON service_categories(tenant_id);
CREATE UNIQUE INDEX uq_service_categories_tenant_external_key ON service_categories(tenant_id, external_key);

-- ============================================================
-- FULFILLMENT MODELS
-- Reusable simple fulfillment for service items (group task, CI, asset).
-- Distinct from ITSM business services.
-- ============================================================
CREATE TABLE fulfillment_models (
  id           uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  external_key text,
  name         text NOT NULL,
  description  text,
  config       jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_active    boolean NOT NULL DEFAULT true,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_fulfillment_models_tenant ON fulfillment_models(tenant_id);
CREATE UNIQUE INDEX uq_fulfillment_models_tenant_external_key ON fulfillment_models(tenant_id, external_key);

-- ============================================================
-- SERVICE CATALOG ITEMS
-- ============================================================
CREATE TABLE service_items (
  id                  uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id           uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  external_key         text,
  category_id         uuid NOT NULL REFERENCES service_categories(id) ON DELETE CASCADE,
  fulfillment_model_id uuid REFERENCES fulfillment_models(id) ON DELETE RESTRICT,
  name                text NOT NULL,
  short_description   text,
  description         text,
  icon                text DEFAULT 'box',
  picture_storage_key text,
  price               numeric(12,2),
  custom_attributes   jsonb NOT NULL DEFAULT '{}',
  form_schema         jsonb NOT NULL DEFAULT '{"fields": []}',
  approval_required   boolean NOT NULL DEFAULT false,
  sla_hours           integer DEFAULT 72,
  creates_incident    boolean NOT NULL DEFAULT false,
  incident_template_id uuid,
  is_active           boolean NOT NULL DEFAULT true,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_service_items_tenant ON service_items(tenant_id);
CREATE INDEX idx_service_items_category ON service_items(category_id);
CREATE INDEX idx_service_items_fulfillment_model ON service_items(fulfillment_model_id);
CREATE UNIQUE INDEX uq_service_items_tenant_external_key ON service_items(tenant_id, external_key);
CREATE INDEX idx_service_items_custom_attributes_gin ON service_items USING gin (custom_attributes);
CREATE INDEX idx_service_items_form_schema_gin ON service_items USING gin (form_schema);

CREATE TABLE service_category_translations (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  category_id uuid NOT NULL REFERENCES service_categories(id) ON DELETE CASCADE,
  locale      text NOT NULL,
  name        text,
  description text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT service_category_translations_locale_check
    CHECK (locale IN ('de', 'de-ch', 'fr', 'it')),
  UNIQUE (tenant_id, category_id, locale)
);
CREATE INDEX idx_service_category_translations_lookup
  ON service_category_translations(tenant_id, category_id, locale);

CREATE TABLE service_item_translations (
  id                uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id         uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  service_item_id   uuid NOT NULL REFERENCES service_items(id) ON DELETE CASCADE,
  locale            text NOT NULL,
  name              text,
  short_description text,
  description       text,
  form_labels       jsonb NOT NULL DEFAULT '{"fields": {}}'::jsonb,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT service_item_translations_locale_check
    CHECK (locale IN ('de', 'de-ch', 'fr', 'it')),
  UNIQUE (tenant_id, service_item_id, locale)
);
CREATE INDEX idx_service_item_translations_lookup
  ON service_item_translations(tenant_id, service_item_id, locale);

-- ============================================================
-- CARTS
-- ============================================================
CREATE TABLE carts (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, user_id)
);

CREATE INDEX idx_carts_tenant ON carts(tenant_id);
CREATE INDEX idx_carts_user ON carts(user_id);

CREATE TABLE cart_items (
  id               uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id        uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  cart_id          uuid NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
  service_item_id uuid NOT NULL REFERENCES service_items(id),
  form_data        jsonb NOT NULL DEFAULT '{}',
  priority         text NOT NULL DEFAULT 'medium'
    CHECK (priority IN ('low', 'medium', 'high', 'critical')),
  notes            text NOT NULL DEFAULT '',
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_cart_items_tenant ON cart_items(tenant_id);
CREATE INDEX idx_cart_items_cart ON cart_items(cart_id);
CREATE INDEX idx_cart_items_service_item ON cart_items(service_item_id);

-- ============================================================
-- REQUESTS
-- ============================================================
CREATE TABLE requests (
  id              uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  number          text NOT NULL,
  requester_id    uuid NOT NULL REFERENCES users(id),
  requested_for   uuid REFERENCES users(id),
  service_item_id uuid NOT NULL REFERENCES service_items(id),
  form_data       jsonb NOT NULL DEFAULT '{}',
  delivery_info   jsonb NOT NULL DEFAULT '{}',
  batch_id        uuid,
  is_active       boolean NOT NULL DEFAULT true,
  status          text NOT NULL DEFAULT 'submitted'
                  CHECK (status IN (
                    'submitted', 'pending_approval', 'approved',
                    'rejected', 'in_progress', 'fulfilled', 'cancelled'
                  )),
  priority        text NOT NULL DEFAULT 'medium'
                  CHECK (priority IN ('low', 'medium', 'high', 'critical')),
  approved_by     uuid REFERENCES users(id),
  approved_at     timestamptz,
  notes           text,
  sla_definition_id uuid,
  sla_due_at      timestamptz,
  sla_breached    boolean NOT NULL DEFAULT false,
  response_due_at timestamptz,
  response_breached boolean NOT NULL DEFAULT false,
  responded_at    timestamptz,
  sla_paused_at   timestamptz,
  sla_paused_ms   bigint NOT NULL DEFAULT 0,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, number)
);

CREATE INDEX idx_requests_tenant ON requests(tenant_id);
CREATE INDEX idx_requests_requester ON requests(requester_id);
CREATE INDEX idx_requests_status ON requests(tenant_id, status);
CREATE INDEX idx_requests_batch ON requests(batch_id) WHERE batch_id IS NOT NULL;
CREATE INDEX idx_requests_form_data_gin ON requests USING gin (form_data);
CREATE INDEX idx_requests_delivery_info_gin ON requests USING gin (delivery_info);
CREATE INDEX idx_requests_sla ON requests(tenant_id, sla_breached, sla_due_at);
CREATE INDEX idx_requests_sla_definition ON requests(sla_definition_id) WHERE sla_definition_id IS NOT NULL;

-- Request number sequence per tenant
CREATE SEQUENCE request_number_seq START 1000;

-- ============================================================
-- SERVICES
-- ============================================================
CREATE TABLE services (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name        text NOT NULL,
  description text,
  assignment_group_id uuid REFERENCES assignment_groups(id) ON DELETE SET NULL,
  cmdb_ci_id  uuid,
  is_active   boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, name)
);

CREATE INDEX idx_services_tenant ON services(tenant_id);

-- ============================================================
-- INCIDENTS
-- ============================================================
CREATE TYPE incident_status_enum AS ENUM (
  'new', 'assigned', 'in_progress', 'pending', 'resolved', 'closed', 'cancelled'
);

CREATE TYPE incident_opened_via_enum AS ENUM (
  'ess', 'walk_in', 'phone', 'email', 'chat', 'monitoring', 'catalog', 'api', 'import'
);

CREATE TABLE incident_categories (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name          text NOT NULL,
  description   text,
  parent_id     uuid REFERENCES incident_categories(id) ON DELETE SET NULL,
  is_active     boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, parent_id, name)
);

CREATE UNIQUE INDEX uq_incident_categories_root_name
  ON incident_categories(tenant_id, name)
  WHERE parent_id IS NULL;

CREATE INDEX idx_incident_categories_tenant
  ON incident_categories(tenant_id, is_active);

CREATE TABLE incident_resolution_codes (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  code          text NOT NULL,
  label         text NOT NULL,
  is_active     boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);

CREATE INDEX idx_incident_resolution_codes_tenant
  ON incident_resolution_codes(tenant_id, is_active);

CREATE TABLE incidents (
  id              uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  number          text NOT NULL,
  request_id      uuid REFERENCES requests(id),
  is_active       boolean NOT NULL DEFAULT true,
  title           text NOT NULL,
  description     text,
  status          incident_status_enum NOT NULL DEFAULT 'new',
  impact          text NOT NULL DEFAULT 'medium'
                  CHECK (impact IN ('low', 'medium', 'high')),
  urgency         text NOT NULL DEFAULT 'medium'
                  CHECK (urgency IN ('low', 'medium', 'high')),
  priority        integer NOT NULL DEFAULT 3
                  CHECK (priority BETWEEN 1 AND 5),
  assigned_to     uuid REFERENCES users(id),
  assignment_group_id uuid REFERENCES assignment_groups(id) ON DELETE SET NULL,
  caller_id       uuid REFERENCES users(id),
  contact_info    text,
  service_id      uuid REFERENCES services(id) ON DELETE SET NULL,
  configuration_item_id uuid,
  category        text,
  subcategory     text,
  category_id     uuid REFERENCES incident_categories(id) ON DELETE RESTRICT,
  closure_category_id uuid REFERENCES incident_categories(id) ON DELETE RESTRICT,
  resolution_code text,
  resolution_code_id uuid REFERENCES incident_resolution_codes(id) ON DELETE RESTRICT,
  pending_reason  text,
  resolution_notes text,
  resolved_at     timestamptz,
  closed_at       timestamptz,
  sla_due_at      timestamptz,
  sla_breached    boolean NOT NULL DEFAULT false,
  response_due_at timestamptz,
  response_breached boolean NOT NULL DEFAULT false,
  responded_at    timestamptz,
  sla_paused_at   timestamptz,
  sla_paused_ms   bigint NOT NULL DEFAULT 0,
  ola_group_id    uuid REFERENCES assignment_groups(id) ON DELETE SET NULL,
  ola_response_due_at timestamptz,
  ola_resolution_due_at timestamptz,
  ola_responded_at timestamptz,
  ola_paused_at   timestamptz,
  ola_paused_ms   bigint NOT NULL DEFAULT 0,
  opened_via      incident_opened_via_enum,
  company_id      uuid REFERENCES companies(id) ON DELETE SET NULL,
  location_id     uuid REFERENCES locations(id) ON DELETE SET NULL,
  parent_incident_id uuid REFERENCES incidents(id) ON DELETE SET NULL,
  duplicate_of_id uuid REFERENCES incidents(id) ON DELETE SET NULL,
  restricted      boolean NOT NULL DEFAULT false,
  reopen_count    integer NOT NULL DEFAULT 0,
  last_reopened_at timestamptz,
  last_reopened_by uuid REFERENCES users(id) ON DELETE SET NULL,
  resolved_by     uuid REFERENCES users(id) ON DELETE SET NULL,
  strike_count    integer NOT NULL DEFAULT 0,
  last_strike_at  timestamptz,
  caused_by_change_id uuid,
  related_change_id uuid,
  knowledge_article_id uuid,
  inactivity_notified_at timestamptz,
  ola_response_breached boolean NOT NULL DEFAULT false,
  ola_resolution_breached boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, number)
);

CREATE INDEX idx_incidents_tenant ON incidents(tenant_id);
CREATE INDEX idx_incidents_status ON incidents(tenant_id, status);
CREATE INDEX idx_incidents_assigned ON incidents(tenant_id, assigned_to);
CREATE INDEX idx_incidents_tenant_ci ON incidents(tenant_id, configuration_item_id) WHERE configuration_item_id IS NOT NULL;
CREATE INDEX idx_incidents_assignment_group ON incidents(assignment_group_id);
CREATE INDEX idx_incidents_sla ON incidents(tenant_id, sla_breached, sla_due_at);
CREATE INDEX idx_incidents_response_due ON incidents(tenant_id, response_breached, response_due_at);
CREATE INDEX idx_incidents_request ON incidents(request_id);
CREATE INDEX idx_incidents_category_id ON incidents(tenant_id, category_id);
CREATE INDEX idx_incidents_closure_category_id ON incidents(tenant_id, closure_category_id);
CREATE INDEX idx_incidents_resolution_code_id ON incidents(tenant_id, resolution_code_id);
CREATE INDEX idx_incidents_opened_via ON incidents(tenant_id, opened_via);
CREATE INDEX idx_incidents_company ON incidents(tenant_id, company_id);
CREATE INDEX idx_incidents_parent ON incidents(tenant_id, parent_incident_id);
CREATE INDEX idx_incidents_caller ON incidents(tenant_id, caller_id);
CREATE INDEX idx_incidents_restricted ON incidents(tenant_id, restricted);

CREATE SEQUENCE incident_number_seq START 1000;

-- ============================================================
-- INCIDENT JOURNAL
-- ============================================================
CREATE TABLE incident_journal (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  incident_id uuid NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  author_id   uuid NOT NULL REFERENCES users(id),
  entry_type  text NOT NULL DEFAULT 'comment'
              CHECK (entry_type IN ('comment', 'work_note', 'state_change', 'assignment')),
  content     text NOT NULL,
  is_customer_visible boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_journal_incident ON incident_journal(incident_id);
CREATE INDEX idx_journal_incident_author_type ON incident_journal(incident_id, author_id, entry_type);

-- ============================================================
-- MAJOR INCIDENTS
-- ============================================================
CREATE TYPE major_incident_status_enum AS ENUM (
  'pending_acceptance',
  'declared',
  'investigating',
  'monitoring',
  'resolved',
  'cancelled'
);

CREATE TYPE major_incident_participant_role_enum AS ENUM (
  'commander', 'comms_lead', 'scribe', 'resolver'
);

CREATE TYPE postmortem_status_enum AS ENUM (
  'draft', 'in_review', 'published'
);

CREATE SEQUENCE major_incident_number_seq START 1000;

CREATE TABLE major_incidents (
  id                    uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id             uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  title                 text NOT NULL,
  number                text NOT NULL,
  description           text,
  resolution_summary    text,
  status                major_incident_status_enum NOT NULL DEFAULT 'declared',
  priority              integer NOT NULL DEFAULT 1
                        CHECK (priority BETWEEN 1 AND 2),
  impact                text NOT NULL DEFAULT 'high'
                        CHECK (impact IN ('low', 'medium', 'high')),
  urgency               text NOT NULL DEFAULT 'high'
                        CHECK (urgency IN ('low', 'medium', 'high')),
  declared_major_at     timestamptz NOT NULL DEFAULT now(),
  resolved_at           timestamptz,
  monitoring_until_at   timestamptz,
  postmortem_due_at     timestamptz,
  affected_service_ids  uuid[] NOT NULL DEFAULT ARRAY[]::uuid[],
  created_by            uuid NOT NULL REFERENCES users(id),
  assigned_team_id      uuid REFERENCES assignment_groups(id) ON DELETE SET NULL,
  primary_incident_id   uuid REFERENCES incidents(id) ON DELETE SET NULL,
  war_room_channel      text,
  timeline              jsonb NOT NULL DEFAULT '[]'::jsonb,
  metadata              jsonb NOT NULL DEFAULT '{}'::jsonb,
  temporal_workflow_id  text,
  postmortem_workflow_id text,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, number)
);

CREATE INDEX idx_major_incidents_tenant ON major_incidents(tenant_id);
CREATE INDEX idx_major_incidents_tenant_status ON major_incidents(tenant_id, status);
CREATE INDEX idx_major_incidents_primary_incident ON major_incidents(tenant_id, primary_incident_id)
  WHERE primary_incident_id IS NOT NULL;

CREATE TABLE major_incident_stakeholder_updates (
  id                uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id         uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  major_incident_id uuid NOT NULL REFERENCES major_incidents(id) ON DELETE CASCADE,
  author_id         uuid NOT NULL REFERENCES users(id),
  audience          text NOT NULL DEFAULT 'external'
                    CHECK (audience IN ('internal', 'external')),
  subject           text NOT NULL DEFAULT '',
  body              text NOT NULL,
  channels          jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_mi_stakeholder_updates_mi ON major_incident_stakeholder_updates(major_incident_id, created_at DESC);

CREATE TABLE major_incident_events (
  id                uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id         uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  major_incident_id uuid NOT NULL REFERENCES major_incidents(id) ON DELETE CASCADE,
  event_type        text NOT NULL,
  payload           jsonb NOT NULL DEFAULT '{}'::jsonb,
  actor_user_id     uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_mi_events_mi ON major_incident_events(major_incident_id, created_at DESC);

CREATE TABLE major_incident_related_incidents (
  id                uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id         uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  major_incident_id uuid NOT NULL REFERENCES major_incidents(id) ON DELETE CASCADE,
  incident_id       uuid NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  link_reason       text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (major_incident_id, incident_id)
);

CREATE INDEX idx_mi_related_tenant ON major_incident_related_incidents(tenant_id);

CREATE TABLE major_incident_participants (
  id                uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id         uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  major_incident_id uuid NOT NULL REFERENCES major_incidents(id) ON DELETE CASCADE,
  role              major_incident_participant_role_enum NOT NULL,
  user_id           uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  assigned_at       timestamptz NOT NULL DEFAULT now(),
  assigned_by       uuid REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX idx_mi_participants_mi ON major_incident_participants(major_incident_id);

CREATE UNIQUE INDEX uq_mi_participant_commander
  ON major_incident_participants(major_incident_id)
  WHERE role = 'commander';

CREATE UNIQUE INDEX uq_mi_participant_comms_lead
  ON major_incident_participants(major_incident_id)
  WHERE role = 'comms_lead';

CREATE UNIQUE INDEX uq_mi_participant_scribe
  ON major_incident_participants(major_incident_id)
  WHERE role = 'scribe';

CREATE TABLE postmortems (
  id                  uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id           uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  major_incident_id   uuid NOT NULL UNIQUE REFERENCES major_incidents(id) ON DELETE CASCADE,
  status              postmortem_status_enum NOT NULL DEFAULT 'draft',
  timeline            jsonb NOT NULL DEFAULT '[]'::jsonb,
  root_causes         text[] NOT NULL DEFAULT ARRAY[]::text[],
  contributing_factors text[] NOT NULL DEFAULT ARRAY[]::text[],
  action_items        jsonb NOT NULL DEFAULT '[]'::jsonb,
  authored_by         uuid REFERENCES users(id) ON DELETE SET NULL,
  published_at        timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_postmortems_tenant ON postmortems(tenant_id);
CREATE INDEX idx_postmortems_status ON postmortems(tenant_id, status);

-- ============================================================
-- CMDB CI CLASSES
-- ============================================================
CREATE TABLE ci_classes (
  id           uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name         text NOT NULL,
  display_name text NOT NULL,
  description  text,
  parent_class uuid REFERENCES ci_classes(id),
  attributes   jsonb NOT NULL DEFAULT '{}',
  icon         text DEFAULT 'server',
  is_active    boolean NOT NULL DEFAULT true,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, name),
  CONSTRAINT ci_classes_parent_not_self CHECK (parent_class IS DISTINCT FROM id)
);

CREATE INDEX idx_ci_classes_tenant ON ci_classes(tenant_id);
CREATE INDEX idx_ci_classes_parent ON ci_classes(parent_class);
CREATE INDEX idx_ci_classes_attributes_gin ON ci_classes USING gin (attributes);

-- ============================================================
-- CMDB CONFIGURATION ITEMS
-- ============================================================
CREATE TYPE ci_status_enum AS ENUM ('installed', 'in_stock', 'maintenance', 'retired', 'planned');

CREATE TABLE configuration_items (
  id           uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  class_id     uuid NOT NULL REFERENCES ci_classes(id),
  name         text NOT NULL,
  display_name text,
  is_active    boolean NOT NULL DEFAULT true,
  status       ci_status_enum NOT NULL DEFAULT 'installed',
  environment  text DEFAULT 'production'
               CHECK (environment IN ('production', 'staging', 'development', 'test')),
  attributes   jsonb NOT NULL DEFAULT '{}',
  managed_by   uuid REFERENCES users(id),
  assigned_to    uuid REFERENCES users(id),
  supported_by   uuid REFERENCES assignment_groups(id),
  location_id    uuid REFERENCES locations(id) ON DELETE SET NULL,
  notes          text,
  external_id_1  text,
  external_id_2  text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_ci_tenant ON configuration_items(tenant_id);
CREATE INDEX idx_ci_class ON configuration_items(class_id);
CREATE INDEX idx_ci_status ON configuration_items(tenant_id, status);
CREATE INDEX idx_ci_assigned ON configuration_items(tenant_id, assigned_to);
CREATE INDEX idx_ci_supported_by ON configuration_items(tenant_id, supported_by);
CREATE INDEX idx_ci_location_id ON configuration_items(tenant_id, location_id);
CREATE INDEX idx_ci_attributes_gin ON configuration_items USING gin (attributes);
CREATE UNIQUE INDEX uq_ci_tenant_external_id_1
  ON configuration_items(tenant_id, external_id_1)
  WHERE external_id_1 IS NOT NULL;
CREATE UNIQUE INDEX uq_ci_tenant_external_id_2
  ON configuration_items(tenant_id, external_id_2)
  WHERE external_id_2 IS NOT NULL;

-- ============================================================
-- CMDB CI RELATIONSHIPS
-- ============================================================
CREATE TABLE ci_relationships (
  id              uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  source_ci_id    uuid NOT NULL REFERENCES configuration_items(id) ON DELETE CASCADE,
  target_ci_id    uuid NOT NULL REFERENCES configuration_items(id) ON DELETE CASCADE,
  relationship_type text NOT NULL DEFAULT 'depends_on'
                  CHECK (relationship_type IN (
                    'depends_on', 'used_by', 'runs_on',
                    'connected_to', 'part_of', 'manages'
                  )),
  notes           text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, source_ci_id, target_ci_id, relationship_type)
);

CREATE INDEX idx_ci_rel_source ON ci_relationships(source_ci_id);
CREATE INDEX idx_ci_rel_target ON ci_relationships(target_ci_id);

-- ============================================================
-- CMDB CI HISTORY
-- ============================================================
CREATE TABLE ci_history (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  ci_id       uuid NOT NULL REFERENCES configuration_items(id) ON DELETE CASCADE,
  changed_by  uuid NOT NULL REFERENCES users(id),
  change_type text NOT NULL CHECK (change_type IN ('create', 'update', 'delete')),
  field_name  text,
  old_value   text,
  new_value   text,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_ci_history_ci ON ci_history(ci_id);
CREATE INDEX idx_ci_history_time ON ci_history(ci_id, created_at DESC);

-- ============================================================
-- PRIORITY MATRIX
-- ============================================================
CREATE TABLE priority_matrix (
  id       uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  impact   text NOT NULL CHECK (impact IN ('low', 'medium', 'high')),
  urgency  text NOT NULL CHECK (urgency IN ('low', 'medium', 'high')),
  priority integer NOT NULL CHECK (priority BETWEEN 1 AND 5),
  UNIQUE (impact, urgency)
);

-- Populate the priority matrix
INSERT INTO priority_matrix (impact, urgency, priority) VALUES
  ('high',   'high',   1),  -- Critical
  ('high',   'medium', 2),  -- High
  ('high',   'low',    3),  -- Moderate
  ('medium', 'high',   2),  -- High
  ('medium', 'medium', 3),  -- Moderate
  ('medium', 'low',    4),  -- Low
  ('low',    'high',   3),  -- Moderate
  ('low',    'medium', 4),  -- Low
  ('low',    'low',    5);  -- Planning

-- ============================================================
-- AI ASSISTANT
-- ============================================================
CREATE TABLE ai_conversations (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  persona     text NOT NULL CHECK (persona IN ('ess', 'agent')),
  context     jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_ai_conversations_user ON ai_conversations(tenant_id, user_id, created_at DESC);

CREATE TABLE ai_messages (
  id               uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  conversation_id  uuid NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
  role             text NOT NULL CHECK (role IN ('system', 'user', 'assistant', 'tool')),
  content          text NOT NULL DEFAULT '',
  tool_calls       jsonb,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_ai_messages_conversation ON ai_messages(conversation_id, created_at ASC);

CREATE TABLE ai_pending_actions (
  id               uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  conversation_id  uuid NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
  action_type      text NOT NULL,
  payload          jsonb NOT NULL,
  validation_errors jsonb,
  status           text NOT NULL DEFAULT 'pending'
                   CHECK (status IN ('pending', 'confirmed', 'cancelled', 'expired')),
  expires_at       timestamptz NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  confirmed_at     timestamptz
);
CREATE INDEX idx_ai_pending_actions_conversation ON ai_pending_actions(conversation_id, status);

CREATE TABLE ai_audit_log (
  id               uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id        uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id          uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  conversation_id  uuid REFERENCES ai_conversations(id) ON DELETE SET NULL,
  action_type      text NOT NULL,
  entity_type      text,
  entity_id        uuid,
  metadata         jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_ai_audit_log_tenant ON ai_audit_log(tenant_id, created_at DESC);

CREATE TABLE incident_ai_suggestions (
  id                  uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  incident_id         uuid NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  tenant_id           uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  suggested_category  text,
  suggested_category_id uuid REFERENCES incident_categories(id) ON DELETE SET NULL,
  suggested_impact    text CHECK (suggested_impact IS NULL OR suggested_impact IN ('low', 'medium', 'high')),
  suggested_urgency   text CHECK (suggested_urgency IS NULL OR suggested_urgency IN ('low', 'medium', 'high')),
  suggested_tags      text[] NOT NULL DEFAULT '{}',
  sentiment           text,
  confidence          numeric(5, 4) CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1)),
  raw_json            jsonb NOT NULL DEFAULT '{}'::jsonb,
  status              text NOT NULL DEFAULT 'pending'
                      CHECK (status IN ('pending', 'accepted', 'rejected')),
  created_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_incident_ai_suggestions_incident ON incident_ai_suggestions(incident_id, created_at DESC);
CREATE INDEX idx_incident_ai_suggestions_tenant_status ON incident_ai_suggestions(tenant_id, status, created_at DESC);


-- ============================================================
-- WORKFLOW START JOBS
-- ============================================================
CREATE TABLE workflow_start_jobs (
  id              uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  job_type        text NOT NULL CHECK (job_type IN (
                    'catalog_fulfillment_start',
                    'notification_dispatch_start',
                    'incident_escalation_start',
                    'incident_autoclose_start',
                    'datasource_schedule_start',
                    'knowledge_approval_start',
                    'major_incident_workflow_start',
                    'report_schedule_start'
                  )),
  workflow_id     text NOT NULL,
  payload         jsonb NOT NULL,
  status          text NOT NULL DEFAULT 'pending'
                  CHECK (status IN ('pending', 'processing', 'completed', 'failed')),
  attempt_count   integer NOT NULL DEFAULT 0,
  max_attempts    integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  locked_at       timestamptz,
  completed_at    timestamptz,
  last_error      text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, job_type, workflow_id)
);

CREATE INDEX idx_workflow_start_jobs_due
  ON workflow_start_jobs(status, next_attempt_at, created_at);
CREATE INDEX idx_workflow_start_jobs_tenant
  ON workflow_start_jobs(tenant_id, status, created_at DESC);

-- ============================================================
-- DATA MANAGEMENT JOBS
-- ============================================================
CREATE TABLE data_management_jobs (
  id              uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  actor_user_id   uuid REFERENCES users(id) ON DELETE SET NULL,
  target          text NOT NULL CHECK (target IN (
                    'incidents', 'requests', 'configuration_items', 'assets', 'problems',
                    'changes', 'knowledge_articles', 'alerts', 'releases', 'improvements'
                  )),
  action          text NOT NULL CHECK (action IN ('delete', 'archive')),
  filters         jsonb NOT NULL,
  include_open    boolean NOT NULL DEFAULT false,
  status          text NOT NULL DEFAULT 'pending'
                  CHECK (status IN ('pending', 'running', 'completed', 'failed', 'cancelled')),
  match_count     integer,
  affected_count  integer NOT NULL DEFAULT 0,
  error           text,
  workflow_id     text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  started_at      timestamptz,
  completed_at    timestamptz,
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_data_management_jobs_tenant
  ON data_management_jobs(tenant_id, created_at DESC);

-- ============================================================
-- SYSTEM METRICS SNAPSHOTS
-- ============================================================
CREATE TABLE system_metrics_db_size_snapshots (
  tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  snapshot_at  timestamptz NOT NULL,
  total_bytes  bigint NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, snapshot_at)
);
CREATE INDEX idx_system_metrics_db_size_snapshots_lookup
  ON system_metrics_db_size_snapshots(tenant_id, snapshot_at DESC);

-- ============================================================
-- METRIC SNAPSHOTS (dashboard trend backlog series)
-- ============================================================
CREATE TABLE metric_snapshots (
  tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  dataset      text NOT NULL,
  metric       text NOT NULL,
  snapshot_at  timestamptz NOT NULL,
  value        numeric NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, dataset, metric, snapshot_at)
);
CREATE INDEX idx_metric_snapshots_lookup
  ON metric_snapshots(tenant_id, dataset, metric, snapshot_at DESC);

-- ============================================================
-- AUDIT & OPERATIONAL
-- ============================================================

CREATE TABLE audit_events (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  category      text NOT NULL,
  action        text NOT NULL,
  level         text NOT NULL DEFAULT 'info',
  entity_type   text,
  entity_id     uuid,
  metadata      jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_audit_events_tenant_created ON audit_events(tenant_id, created_at DESC);
CREATE INDEX idx_audit_events_category ON audit_events(tenant_id, category, created_at DESC);

CREATE TABLE config_deployment_runs (
  id               uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id        uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  actor_user_id    uuid REFERENCES users(id) ON DELETE SET NULL,
  package_name     text NOT NULL,
  package_checksum text NOT NULL,
  source_metadata  jsonb NOT NULL DEFAULT '{}'::jsonb,
  dry_run          boolean NOT NULL DEFAULT false,
  status           text NOT NULL CHECK (status IN ('validated', 'applied', 'failed')),
  summary          jsonb NOT NULL DEFAULT '{}'::jsonb,
  result           jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at       timestamptz NOT NULL DEFAULT now(),
  applied_at       timestamptz
);
CREATE INDEX idx_config_deployment_runs_tenant_created ON config_deployment_runs(tenant_id, created_at DESC);

CREATE TABLE worker_heartbeats (
  worker_name  text PRIMARY KEY,
  last_seen_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE schema_migrations (
  version     text PRIMARY KEY CHECK (version ~ '^v[0-9]{2}[.][0-9]{2}[.][0-9]{2}$'),
  name        text NOT NULL,
  applied_at  timestamptz NOT NULL DEFAULT now(),
  checksum    text
);

INSERT INTO schema_migrations (version, name) VALUES
  ('v00.01.00', '001_initial_schema'),
  ('v00.01.01', 'data_sources_external_key'),
  ('v00.01.02', 'configuration_items_external_ids_and_status'),
  ('v00.01.03', 'change_number_seq_after_seed'),
  ('v00.01.04', 'sla_hardening'),
  ('v00.01.05', 'known_errors_kb_article'),
  ('v00.01.11', 'change_risk_questionnaire'),
  ('v00.01.12', 'notification_webhooks'),
  ('v00.01.13', 'ai_triage_suggestions'),
  ('v00.01.14', 'itam_discovery_external_ids_and_intune'),
  ('v00.01.15', 'incident_sla_controls_and_change_conflict_gate'),
  ('v00.01.16', 'change_post_implementation_review'),
  ('v00.01.17', 'problem_recurrence_scan'),
  ('v00.01.18', 'continual_improvement'),
  ('v00.01.19', 'improvement_journal'),
  ('v00.01.20', 'assignment_group_ola'),
  ('v00.01.21', 'chat_threads'),
  ('v00.01.22', 'event_management'),
  ('v00.01.23', 'servicenow_migrator'),
  ('v00.01.24', 'cost_center_responsible'),
  ('v00.01.25', 'department_manager'),
  ('v00.01.26', 'fulfillment_models'),
  ('v00.01.27', 'request_task_cancelled'),
  ('v00.01.28', 'users_phone_and_lockout'),
  ('v00.01.29', 'data_management'),
  ('v00.01.30', 'data_management_targets'),
  ('v00.01.31', 'incident_classification'),
  ('v00.01.32', 'custom_fields'),
  ('v00.01.33', 'record_links'),
  ('v00.01.34', 'inbound_email'),
  ('v00.01.35', 'email_templates_signatures'),
  ('v00.01.36', 'work_logs'),
  ('v00.01.37', 'satisfaction_responses'),
  ('v00.01.38', 'checklists'),
  ('v00.01.39', 'checklist_item_done_fix'),
  ('v00.01.40', 'change_collaboration'),
  ('v00.01.41', 'sla_notification_ledger'),
  ('v00.01.42', 'asset_assignment_history'),
  ('v00.01.43', 'on_call_rota'),
  ('v00.01.44', 'integrity_constraints'),
  ('v00.01.45', 'tenant_scoped_auth_and_kb_numbers'),
  ('v00.01.46', 'resumable_imports_and_migration_checksums'),
  ('v00.01.47', 'user_sessions'),
  ('v00.01.48', 'session_cookie_lookup'),
  ('v00.01.49', 'ci_class_hierarchy'),
  ('v00.01.50', 'security_rls_hardening'),
  ('v00.01.51', 'reliability_indexes'),
  ('v00.01.52', 'msp_tenancy'),
  ('v00.01.53', 'incident_management_gaps'),
  ('v00.01.54', 'knowledge_management_gaps'),
  ('v00.01.55', 'knowledge_outdated_versions'),
  ('v00.01.56', 'problem_status_cancelled'),
  ('v00.01.57', 'problem_management_gaps'),
  ('v00.01.58', 'change_phase_tasks'),
  ('v00.01.59', 'ai_triage_category_id'),
  ('v00.01.60', 'notification_locale_and_email_footers'),
  ('v00.01.61', 'notification_locale_preference_read'),
  ('v00.01.62', 'service_health'),
  ('v00.01.63', 'catalog_localization'),
  ('v00.01.64', 'recurring_holidays'),
  ('v00.01.65', 'query_performance'),
  ('v00.01.66', 'cmdb_service_mapping'),
  ('v00.01.67', 'managed_cloud_definer'),
  ('v00.01.68', 'ldap_mfa'),
  ('v00.01.69', 'email_channel'),
  ('v00.01.70', 'itam_contracts_entitlements_jamf'),
  ('v00.01.71', 'reporting_exports_and_schedules'),
  ('v00.01.72', 'knowledge_localization'),
  ('v00.01.73', 'request_sla_releases_custom_fields');

-- ============================================================
-- TRIGGERS AUTO-UPDATE UPDATED_AT
-- ============================================================
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_incident_categories_updated_at
  BEFORE UPDATE ON incident_categories
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER trg_rota_shifts_updated_at
  BEFORE UPDATE ON rota_shifts
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER trg_incident_resolution_codes_updated_at
  BEFORE UPDATE ON incident_resolution_codes
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

DO $$
DECLARE
  tbl text;
BEGIN
  FOR tbl IN
    SELECT unnest(ARRAY[
      'tenants', 'departments', 'cost_centers', 'roles', 'processes',
      'users', 'companies', 'locations', 'user_preferences', 'user_dashboards', 'assignment_groups', 'services',
      'service_categories', 'service_category_translations',
      'service_items', 'service_item_translations', 'fulfillment_models',
      'requests', 'workflow_start_jobs', 'data_management_jobs', 'ai_conversations', 'incidents', 'major_incidents', 'postmortems', 'ci_classes', 'configuration_items'
    ])
  LOOP
    EXECUTE format(
      'CREATE TRIGGER trg_%s_updated_at
         BEFORE UPDATE ON %I
         FOR EACH ROW EXECUTE FUNCTION update_updated_at()',
      tbl, tbl
    );
  END LOOP;
END;
$$;

-- ============================================================
-- ITAM ASSET MANAGEMENT
-- ============================================================

-- status lifecycle (Zod): ordered | received | in_stock | in_use | maintenance | retired | disposed
CREATE TABLE assets (
  id                    uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id             uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  asset_tag             text NOT NULL,
  name                  text NOT NULL,
  category              text NOT NULL DEFAULT 'hardware',
  status                text NOT NULL DEFAULT 'in_use',
  owner_user_id         uuid REFERENCES users(id) ON DELETE SET NULL,
  linked_ci_id          uuid REFERENCES configuration_items(id) ON DELETE SET NULL,
  vendor_name           text,
  purchase_cost         numeric(12,2),
  purchase_currency     text NOT NULL DEFAULT 'USD',
  purchase_date         date,
  warranty_expires_at   date,
  contract_ref          text,
  contract_id           uuid,
  depreciation_months   integer,
  notes                 text,
  external_id_1         text,
  external_id_2         text,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, asset_tag)
);
CREATE INDEX idx_assets_tenant_status ON assets(tenant_id, status, category);
CREATE UNIQUE INDEX uq_assets_tenant_external_id_1
  ON assets(tenant_id, external_id_1)
  WHERE external_id_1 IS NOT NULL;
CREATE UNIQUE INDEX uq_assets_tenant_external_id_2
  ON assets(tenant_id, external_id_2)
  WHERE external_id_2 IS NOT NULL;
CREATE TRIGGER trg_assets_updated_at
  BEFORE UPDATE ON assets
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TABLE asset_assignments (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  asset_id      uuid NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  assigned_by   uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  assigned_at   timestamptz NOT NULL DEFAULT now(),
  returned_at   timestamptz,
  notes         text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT asset_assignments_return_chk
    CHECK (returned_at IS NULL OR returned_at >= assigned_at)
);

CREATE INDEX idx_asset_assignments_asset
  ON asset_assignments(tenant_id, asset_id, assigned_at DESC);

CREATE UNIQUE INDEX uq_asset_assignments_open
  ON asset_assignments(tenant_id, asset_id)
  WHERE returned_at IS NULL;

CREATE TRIGGER trg_asset_assignments_updated_at
  BEFORE UPDATE ON asset_assignments
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TABLE suppliers (
  id              uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name            text NOT NULL,
  contact_email   text,
  phone           text,
  website         text,
  notes           text,
  is_active       boolean NOT NULL DEFAULT true,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, name)
);
CREATE INDEX idx_suppliers_tenant ON suppliers(tenant_id, is_active);
CREATE TRIGGER trg_suppliers_updated_at
  BEFORE UPDATE ON suppliers
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TABLE supplier_contracts (
  id              uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  supplier_id     uuid NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
  number          text NOT NULL,
  name            text NOT NULL,
  contract_type   text NOT NULL DEFAULT 'support'
                  CHECK (contract_type IN ('purchase', 'lease', 'support', 'maintenance', 'subscription', 'other')),
  status          text NOT NULL DEFAULT 'active'
                  CHECK (status IN ('draft', 'active', 'expired', 'cancelled')),
  start_date      date,
  end_date        date,
  cost            numeric(12,2),
  currency        text NOT NULL DEFAULT 'USD',
  notes           text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, number)
);
CREATE INDEX idx_supplier_contracts_tenant_status ON supplier_contracts(tenant_id, status, end_date);
CREATE INDEX idx_supplier_contracts_supplier ON supplier_contracts(tenant_id, supplier_id);
CREATE TRIGGER trg_supplier_contracts_updated_at
  BEFORE UPDATE ON supplier_contracts
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

ALTER TABLE assets
  ADD CONSTRAINT assets_contract_id_fkey
  FOREIGN KEY (contract_id) REFERENCES supplier_contracts(id) ON DELETE SET NULL;
CREATE INDEX idx_assets_contract ON assets(tenant_id, contract_id)
  WHERE contract_id IS NOT NULL;

CREATE TABLE software_products (
  id              uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name            text NOT NULL,
  publisher       text,
  version         text NOT NULL DEFAULT '',
  category        text,
  notes           text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, name, version)
);
CREATE INDEX idx_software_products_tenant ON software_products(tenant_id, name);
CREATE TRIGGER trg_software_products_updated_at
  BEFORE UPDATE ON software_products
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TABLE software_entitlements (
  id              uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  product_id      uuid NOT NULL REFERENCES software_products(id) ON DELETE RESTRICT,
  contract_id     uuid REFERENCES supplier_contracts(id) ON DELETE SET NULL,
  license_type    text NOT NULL DEFAULT 'subscription'
                  CHECK (license_type IN ('perpetual', 'subscription', 'concurrent', 'oem', 'other')),
  seats_purchased integer NOT NULL DEFAULT 1 CHECK (seats_purchased >= 0),
  expires_at      date,
  notes           text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_software_entitlements_tenant ON software_entitlements(tenant_id, product_id);
CREATE TRIGGER trg_software_entitlements_updated_at
  BEFORE UPDATE ON software_entitlements
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TABLE software_entitlement_assignments (
  id              uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  entitlement_id  uuid NOT NULL REFERENCES software_entitlements(id) ON DELETE CASCADE,
  user_id         uuid REFERENCES users(id) ON DELETE SET NULL,
  asset_id        uuid REFERENCES assets(id) ON DELETE SET NULL,
  assigned_at     timestamptz NOT NULL DEFAULT now(),
  notes           text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (user_id IS NOT NULL OR asset_id IS NOT NULL)
);
CREATE UNIQUE INDEX uq_entitlement_assignment_user
  ON software_entitlement_assignments(tenant_id, entitlement_id, user_id)
  WHERE user_id IS NOT NULL;
CREATE UNIQUE INDEX uq_entitlement_assignment_asset
  ON software_entitlement_assignments(tenant_id, entitlement_id, asset_id)
  WHERE asset_id IS NOT NULL;

-- ============================================================
-- CUSTOM FIELDS (incident / change / asset)
-- ============================================================
CREATE TABLE field_definitions (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  entity_type   text NOT NULL
                CHECK (entity_type IN ('incident', 'change', 'asset', 'problem', 'request', 'release', 'configuration_item')),
  field_key     text NOT NULL
                CHECK (
                  char_length(field_key) BETWEEN 1 AND 64
                  AND field_key ~ '^[a-z][a-z0-9_]*$'
                ),
  label         text NOT NULL,
  field_type    text NOT NULL
                CHECK (field_type IN (
                  'text', 'textarea', 'date', 'number', 'email', 'checkbox',
                  'select', 'multiselect', 'cmdb_ref', 'user_ref', 'location_ref'
                )),
  config        jsonb NOT NULL DEFAULT '{}'::jsonb,
  required_on   text NOT NULL DEFAULT ''
                CHECK (required_on IN ('', 'create', 'resolve')),
  sort_order    integer NOT NULL DEFAULT 0,
  is_active     boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, entity_type, field_key)
);
CREATE INDEX idx_field_definitions_tenant_entity
  ON field_definitions(tenant_id, entity_type, is_active, sort_order);
CREATE TRIGGER trg_field_definitions_updated_at
  BEFORE UPDATE ON field_definitions
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TABLE field_options (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  field_id      uuid NOT NULL REFERENCES field_definitions(id) ON DELETE CASCADE,
  value         text NOT NULL,
  label         text NOT NULL,
  sort_order    integer NOT NULL DEFAULT 0,
  is_active     boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (field_id, value)
);
CREATE INDEX idx_field_options_field ON field_options(field_id, sort_order);
CREATE TRIGGER trg_field_options_updated_at
  BEFORE UPDATE ON field_options
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TABLE field_values (
  id                 uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id          uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  entity_type        text NOT NULL
                     CHECK (entity_type IN ('incident', 'change', 'asset', 'problem', 'request', 'release', 'configuration_item')),
  entity_id          uuid NOT NULL,
  field_id           uuid NOT NULL REFERENCES field_definitions(id) ON DELETE RESTRICT,
  value_text         text,
  value_number       numeric,
  value_bool         boolean,
  value_timestamptz  timestamptz,
  value_json         jsonb,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, entity_type, entity_id, field_id)
);
CREATE INDEX idx_field_values_entity ON field_values(tenant_id, entity_type, entity_id);
CREATE INDEX idx_field_values_field ON field_values(tenant_id, field_id);
CREATE TRIGGER trg_field_values_updated_at
  BEFORE UPDATE ON field_values
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE OR REPLACE FUNCTION enforce_field_value_shape()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  def_entity text;
  def_type   text;
  set_count  integer;
  expected   text;
BEGIN
  SELECT fd.entity_type, fd.field_type
    INTO def_entity, def_type
  FROM field_definitions fd
  WHERE fd.id = NEW.field_id
    AND fd.tenant_id = NEW.tenant_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'field_values: field_id % not found for tenant', NEW.field_id;
  END IF;

  IF NEW.entity_type IS DISTINCT FROM def_entity THEN
    RAISE EXCEPTION
      'field_values.entity_type (%) must match field_definitions.entity_type (%)',
      NEW.entity_type, def_entity;
  END IF;

  set_count :=
    (NEW.value_text IS NOT NULL)::int
    + (NEW.value_number IS NOT NULL)::int
    + (NEW.value_bool IS NOT NULL)::int
    + (NEW.value_timestamptz IS NOT NULL)::int
    + (NEW.value_json IS NOT NULL)::int;

  IF set_count <> 1 THEN
    RAISE EXCEPTION 'field_values: exactly one value column must be set (got %)', set_count;
  END IF;

  expected := CASE def_type
    WHEN 'number' THEN 'value_number'
    WHEN 'checkbox' THEN 'value_bool'
    WHEN 'date' THEN 'value_timestamptz'
    WHEN 'multiselect' THEN 'value_json'
    ELSE 'value_text'
  END;

  IF (expected = 'value_text' AND NEW.value_text IS NULL)
     OR (expected = 'value_number' AND NEW.value_number IS NULL)
     OR (expected = 'value_bool' AND NEW.value_bool IS NULL)
     OR (expected = 'value_timestamptz' AND NEW.value_timestamptz IS NULL)
     OR (expected = 'value_json' AND NEW.value_json IS NULL)
  THEN
    RAISE EXCEPTION 'field_values: field_type % requires %', def_type, expected;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_field_values_shape
  BEFORE INSERT OR UPDATE ON field_values
  FOR EACH ROW EXECUTE FUNCTION enforce_field_value_shape();

-- ============================================================
-- RECORD LINKS (bidirectional cross-entity relations)
-- ============================================================
CREATE TABLE record_links (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  source_type   text NOT NULL
                CHECK (source_type IN (
                  'incident', 'request', 'problem', 'change',
                  'configuration_item', 'asset', 'knowledge'
                )),
  source_id     uuid NOT NULL,
  target_type   text NOT NULL
                CHECK (target_type IN (
                  'incident', 'request', 'problem', 'change',
                  'configuration_item', 'asset', 'knowledge'
                )),
  target_id     uuid NOT NULL,
  link_type     text NOT NULL
                CHECK (link_type IN ('related', 'parent', 'duplicate')),
  created_by    uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT (source_type = target_type AND source_id = target_id))
);
CREATE UNIQUE INDEX idx_record_links_undirected_pair
  ON record_links (
    tenant_id,
    LEAST(source_type || ':' || source_id::text, target_type || ':' || target_id::text),
    GREATEST(source_type || ':' || source_id::text, target_type || ':' || target_id::text)
  );
CREATE INDEX idx_record_links_source ON record_links(tenant_id, source_type, source_id);
CREATE INDEX idx_record_links_target ON record_links(tenant_id, target_type, target_id);

-- ============================================================
-- INBOUND EMAIL
-- ============================================================
CREATE TABLE mailboxes (
  id                      uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id               uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name                    text NOT NULL,
  address                 text NOT NULL,
  credential_slug         text NOT NULL,
  protocol                text NOT NULL DEFAULT 'imap'
                          CHECK (protocol IN ('imap', 'graph')),
  config                  jsonb NOT NULL DEFAULT '{}'::jsonb,
  assignment_group_id     uuid REFERENCES assignment_groups(id) ON DELETE SET NULL,
  default_service_id      uuid REFERENCES services(id) ON DELETE SET NULL,
  default_service_item_id uuid REFERENCES service_items(id) ON DELETE SET NULL,
  poll_interval_seconds   integer NOT NULL DEFAULT 60
                          CHECK (poll_interval_seconds BETWEEN 30 AND 86400),
  last_polled_at          timestamptz,
  last_uid                bigint,
  poll_cursor             text,
  is_active               boolean NOT NULL DEFAULT true,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, address)
);
CREATE INDEX idx_mailboxes_tenant_active ON mailboxes(tenant_id, is_active);
CREATE TRIGGER trg_mailboxes_updated_at
  BEFORE UPDATE ON mailboxes
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TABLE inbound_email_rules (
  id                        uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id                 uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  mailbox_id                uuid REFERENCES mailboxes(id) ON DELETE CASCADE,
  name                      text NOT NULL,
  sort_order                integer NOT NULL DEFAULT 0,
  is_active                 boolean NOT NULL DEFAULT true,
  stop_on_match             boolean NOT NULL DEFAULT true,
  match_from_contains       text,
  match_from_regex          text,
  match_subject_contains    text,
  match_subject_regex       text,
  match_body_contains       text,
  match_has_ticket_ref      boolean NOT NULL DEFAULT false,
  match_in_reply_to_known   boolean NOT NULL DEFAULT false,
  action                    text NOT NULL
                            CHECK (action IN (
                              'create_incident', 'update_incident',
                              'create_request', 'update_request',
                              'ignore'
                            )),
  service_item_id           uuid REFERENCES service_items(id) ON DELETE SET NULL,
  require_open_incident     boolean NOT NULL DEFAULT true,
  journal_entry_type        text NOT NULL DEFAULT 'comment'
                            CHECK (journal_entry_type IN ('comment', 'work_note')),
  created_at                timestamptz NOT NULL DEFAULT now(),
  updated_at                timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_inbound_email_rules_mailbox
  ON inbound_email_rules(tenant_id, mailbox_id, is_active, sort_order);
CREATE TRIGGER trg_inbound_email_rules_updated_at
  BEFORE UPDATE ON inbound_email_rules
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TABLE email_messages (
  id                  uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id           uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  mailbox_id          uuid REFERENCES mailboxes(id) ON DELETE SET NULL,
  direction           text NOT NULL
                      CHECK (direction IN ('inbound', 'outbound')),
  message_id          text,
  in_reply_to         text,
  from_address        text NOT NULL DEFAULT '',
  to_addresses        text NOT NULL DEFAULT '',
  subject             text NOT NULL DEFAULT '',
  body_text           text,
  body_html           text,
  incident_id         uuid REFERENCES incidents(id) ON DELETE SET NULL,
  request_id          uuid REFERENCES requests(id) ON DELETE SET NULL,
  references_header   text,
  processing_status   text NOT NULL DEFAULT 'received'
                      CHECK (processing_status IN (
                        'received', 'matched', 'created', 'updated',
                        'ignored', 'skipped_closed', 'error'
                      )),
  processing_notes    text,
  matched_rule_id     uuid REFERENCES inbound_email_rules(id) ON DELETE SET NULL,
  processed_at        timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX uq_email_messages_tenant_mailbox_message_id
  ON email_messages(tenant_id, mailbox_id, message_id)
  WHERE message_id IS NOT NULL;
CREATE INDEX idx_email_messages_mailbox
  ON email_messages(tenant_id, mailbox_id, created_at DESC);
CREATE INDEX idx_email_messages_incident
  ON email_messages(tenant_id, incident_id)
  WHERE incident_id IS NOT NULL;
CREATE INDEX idx_email_messages_request
  ON email_messages(tenant_id, request_id)
  WHERE request_id IS NOT NULL;
CREATE INDEX idx_email_messages_in_reply_to
  ON email_messages(tenant_id, in_reply_to)
  WHERE in_reply_to IS NOT NULL;

CREATE TABLE email_templates (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name        text NOT NULL,
  subject     text NOT NULL DEFAULT '',
  body        text NOT NULL DEFAULT '',
  locale      text NOT NULL DEFAULT 'en',
  sort_order  integer NOT NULL DEFAULT 100,
  is_active   boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, name, locale)
);

CREATE INDEX idx_email_templates_tenant_active
  ON email_templates(tenant_id, is_active, sort_order);
CREATE TRIGGER trg_email_templates_updated_at
  BEFORE UPDATE ON email_templates
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TABLE user_email_signatures (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body        text NOT NULL DEFAULT '',
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, user_id)
);

CREATE INDEX idx_user_email_signatures_user
  ON user_email_signatures(tenant_id, user_id);
CREATE TRIGGER trg_user_email_signatures_updated_at
  BEFORE UPDATE ON user_email_signatures
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TABLE work_logs (
  id                   uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id            uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  entity_type          text NOT NULL
                       CHECK (entity_type IN ('incident', 'request_task', 'problem_task', 'change')),
  entity_id            uuid NOT NULL,
  user_id              uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  minutes              integer NOT NULL CHECK (minutes > 0 AND minutes <= 24 * 60),
  worked_on            date NOT NULL DEFAULT (CURRENT_DATE),
  note                 text,
  is_customer_visible  boolean NOT NULL DEFAULT false,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_work_logs_entity
  ON work_logs(tenant_id, entity_type, entity_id, worked_on DESC);
CREATE INDEX idx_work_logs_user
  ON work_logs(tenant_id, user_id, worked_on DESC);
CREATE TRIGGER trg_work_logs_updated_at
  BEFORE UPDATE ON work_logs
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TABLE satisfaction_responses (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  incident_id   uuid NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  score         integer CHECK (score IS NULL OR (score >= 1 AND score <= 5)),
  comment       text,
  submitted_at  timestamptz,
  token         text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT satisfaction_responses_incident_unique UNIQUE (incident_id),
  CONSTRAINT satisfaction_responses_token_unique UNIQUE (token),
  CONSTRAINT satisfaction_responses_submitted_chk CHECK (
    (submitted_at IS NULL AND score IS NULL)
    OR (submitted_at IS NOT NULL AND score IS NOT NULL)
  )
);

CREATE INDEX idx_satisfaction_responses_tenant_incident
  ON satisfaction_responses(tenant_id, incident_id);
CREATE TRIGGER trg_satisfaction_responses_updated_at
  BEFORE UPDATE ON satisfaction_responses
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TABLE checklist_templates (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name          text NOT NULL,
  entity_type   text NOT NULL
                CHECK (entity_type IN ('incident', 'change')),
  description   text,
  is_active     boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT checklist_templates_name_unique UNIQUE (tenant_id, entity_type, name)
);

CREATE INDEX idx_checklist_templates_entity
  ON checklist_templates(tenant_id, entity_type, is_active);
CREATE TRIGGER trg_checklist_templates_updated_at
  BEFORE UPDATE ON checklist_templates
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TABLE checklist_template_items (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  template_id   uuid NOT NULL REFERENCES checklist_templates(id) ON DELETE CASCADE,
  label         text NOT NULL,
  sort_order    integer NOT NULL DEFAULT 0,
  required      boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_checklist_template_items_template
  ON checklist_template_items(tenant_id, template_id, sort_order);
CREATE TRIGGER trg_checklist_template_items_updated_at
  BEFORE UPDATE ON checklist_template_items
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TABLE checklist_instances (
  id             uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id      uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  entity_type    text NOT NULL
                 CHECK (entity_type IN ('incident', 'change')),
  entity_id      uuid NOT NULL,
  template_id    uuid REFERENCES checklist_templates(id) ON DELETE RESTRICT,
  template_name  text NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT checklist_instances_entity_template_unique
    UNIQUE (tenant_id, entity_type, entity_id, template_id)
);

CREATE INDEX idx_checklist_instances_entity
  ON checklist_instances(tenant_id, entity_type, entity_id);
CREATE TRIGGER trg_checklist_instances_updated_at
  BEFORE UPDATE ON checklist_instances
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TABLE checklist_instance_items (
  id                uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id         uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  instance_id       uuid NOT NULL REFERENCES checklist_instances(id) ON DELETE CASCADE,
  template_item_id  uuid REFERENCES checklist_template_items(id) ON DELETE SET NULL,
  label             text NOT NULL,
  sort_order        integer NOT NULL DEFAULT 0,
  required          boolean NOT NULL DEFAULT false,
  is_done           boolean NOT NULL DEFAULT false,
  done_by           uuid REFERENCES users(id) ON DELETE SET NULL,
  done_at           timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT checklist_instance_items_done_chk CHECK (
    (is_done = false AND done_at IS NULL AND done_by IS NULL)
    OR (is_done = true AND done_at IS NOT NULL AND done_by IS NOT NULL)
  )
);

CREATE INDEX idx_checklist_instance_items_instance
  ON checklist_instance_items(tenant_id, instance_id, sort_order);
CREATE INDEX idx_checklist_instance_items_open_required
  ON checklist_instance_items(tenant_id, instance_id)
  WHERE required = true AND is_done = false;
CREATE TRIGGER trg_checklist_instance_items_updated_at
  BEFORE UPDATE ON checklist_instance_items
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

ALTER TABLE requests
  ADD COLUMN provisioned_ci_id uuid REFERENCES configuration_items(id) ON DELETE SET NULL,
  ADD COLUMN provisioned_asset_id uuid REFERENCES assets(id) ON DELETE SET NULL;

CREATE INDEX idx_requests_provisioned_ci ON requests(provisioned_ci_id);
CREATE INDEX idx_requests_provisioned_asset ON requests(provisioned_asset_id);

-- ============================================================
-- FUNCTION CALCULATE PRIORITY
-- ============================================================
CREATE OR REPLACE FUNCTION calculate_priority(p_impact text, p_urgency text)
RETURNS integer AS $$
  SELECT priority FROM priority_matrix
  WHERE impact = p_impact AND urgency = p_urgency;
$$ LANGUAGE sql STABLE;

-- ============================================================
-- FUNCTION CMDB IMPACT ANALYSIS
-- ============================================================
-- Impact = CIs that would be affected if this CI goes down (dependents).
-- depends_on / runs_on / part_of: source needs target, so a target failure hits the source.
-- used_by: source is used by target, so a source failure hits the target.
-- part_of is walked both ways: children of a failed parent, and a parent of a failed child.
CREATE OR REPLACE FUNCTION cmdb_impact_analysis(p_ci_id uuid, p_depth integer DEFAULT 5)
RETURNS TABLE(
  ci_id uuid,
  ci_name text,
  relationship_type text,
  depth integer
) AS $$
WITH RECURSIVE dependents AS (
  SELECT p_ci_id AS ci_id, 0 AS depth, NULL::text AS relationship_type
  UNION
  SELECT nxt.ci_id, d.depth + 1, nxt.relationship_type
  FROM dependents d
  JOIN LATERAL (
    SELECT r.source_ci_id AS ci_id, r.relationship_type
      FROM ci_relationships r
     WHERE r.target_ci_id = d.ci_id
       AND r.relationship_type IN ('depends_on', 'runs_on', 'part_of')
    UNION
    SELECT r.target_ci_id, r.relationship_type
      FROM ci_relationships r
     WHERE r.source_ci_id = d.ci_id
       AND r.relationship_type IN ('used_by', 'part_of')
  ) nxt ON true
  WHERE d.depth < p_depth
    AND nxt.ci_id IS DISTINCT FROM p_ci_id
)
SELECT DISTINCT ON (dependents.ci_id)
       dependents.ci_id,
       ci.name,
       dependents.relationship_type,
       dependents.depth
  FROM dependents
  JOIN configuration_items ci ON ci.id = dependents.ci_id
 WHERE dependents.depth > 0
 ORDER BY dependents.ci_id, dependents.depth;
$$ LANGUAGE sql STABLE;

-- ============================================================
-- SEED DATA
-- ============================================================

-- Demo tenant
INSERT INTO tenants (id, name, slug) VALUES
  ('a0000000-0000-0000-0000-000000000001', 'Acme Corp', 'acme');

-- Demo departments
INSERT INTO departments (id, tenant_id, name, description) VALUES
  ('a1000000-0000-0000-0000-000000000001',
   'a0000000-0000-0000-0000-000000000001',
   'IT', 'Information Technology'),
  ('a1000000-0000-0000-0000-000000000002',
   'a0000000-0000-0000-0000-000000000001',
   'Engineering', 'Software Engineering'),
  ('a1000000-0000-0000-0000-000000000003',
   'a0000000-0000-0000-0000-000000000001',
   'Finance', 'Finance & Accounting'),
  ('a1000000-0000-0000-0000-000000000004',
   'a0000000-0000-0000-0000-000000000001',
   'HR', 'Human Resources'),
  ('a1000000-0000-0000-0000-000000000005',
   'a0000000-0000-0000-0000-000000000001',
   'Sales', 'Sales & Business Development');

-- Demo cost centers
INSERT INTO cost_centers (id, tenant_id, code, name, description) VALUES
  ('a2000000-0000-0000-0000-000000000001',
   'a0000000-0000-0000-0000-000000000001',
   'CC-IT-001', 'IT Operations', 'IT department operational costs'),
  ('a2000000-0000-0000-0000-000000000002',
   'a0000000-0000-0000-0000-000000000001',
   'CC-ENG-001', 'Engineering', 'Engineering department costs'),
  ('a2000000-0000-0000-0000-000000000003',
   'a0000000-0000-0000-0000-000000000001',
   'CC-FIN-001', 'Finance', 'Finance department costs'),
  ('a2000000-0000-0000-0000-000000000004',
   'a0000000-0000-0000-0000-000000000001',
   'CC-HR-001', 'Human Resources', 'HR department costs'),
  ('a2000000-0000-0000-0000-000000000005',
   'a0000000-0000-0000-0000-000000000001',
   'CC-SAL-001', 'Sales', 'Sales department costs');

-- Demo roles
INSERT INTO roles (id, tenant_id, name, description) VALUES
  ('a3000000-0000-0000-0000-000000000001',
   'a0000000-0000-0000-0000-000000000001',
   'admin', 'Full system administrator'),
  ('a3000000-0000-0000-0000-000000000002',
   'a0000000-0000-0000-0000-000000000001',
   'fulfiller', 'IT support agent / fulfiller'),
  ('a3000000-0000-0000-0000-000000000003',
   'a0000000-0000-0000-0000-000000000001',
   'user', 'Standard end user'),
  ('a3000000-0000-0000-0000-000000000004',
   'a0000000-0000-0000-0000-000000000001',
   'approver', 'Can approve service requests'),
  ('a3000000-0000-0000-0000-000000000005',
   'a0000000-0000-0000-0000-000000000001',
   'asset_manager', 'Can manage CMDB assets'),
  ('a3000000-0000-0000-0000-000000000006',
   'a0000000-0000-0000-0000-000000000001',
   'configuration_manager', 'Can create and edit configuration items'),
  ('a3000000-0000-0000-0000-000000000007',
   'a0000000-0000-0000-0000-000000000001',
   'problem', 'Can manage and work on problems'),
  ('a3000000-0000-0000-0000-000000000008',
   'a0000000-0000-0000-0000-000000000001',
   'change_manager', 'Can manage and approve changes'),
  ('a3000000-0000-0000-0000-000000000009',
   'a0000000-0000-0000-0000-000000000001',
   'catalog_designer', 'Can design catalog service items and tasks'),
  ('a3000000-0000-0000-0000-000000000010',
   'a0000000-0000-0000-0000-000000000001',
   'credential_manager', 'Can create and rotate encrypted integration credentials'),
  ('a3000000-0000-0000-0000-000000000011',
   'a0000000-0000-0000-0000-000000000001',
   'knowledge', 'Can create, review, and publish knowledge articles'),
  ('a3000000-0000-0000-0000-000000000012',
   'a0000000-0000-0000-0000-000000000001',
   'report_viewer', 'Can view and run shared reports'),
  ('a3000000-0000-0000-0000-000000000013',
   'a0000000-0000-0000-0000-000000000001',
   'report_creator', 'Can create and edit reports'),
  ('a3000000-0000-0000-0000-000000000014',
   'a0000000-0000-0000-0000-000000000001',
   'report_admin', 'Can manage all tenant reports and sharing'),
  ('a3000000-0000-0000-0000-000000000015',
   'a0000000-0000-0000-0000-000000000001',
   'major_incident_manager', 'Owns major incident response: accept, war room actions, postmortem'),
  ('a3000000-0000-0000-0000-000000000016',
   'a0000000-0000-0000-0000-000000000001',
   'event_operator', 'Can view and work monitoring alerts'),
  ('a3000000-0000-0000-0000-000000000017',
   'a0000000-0000-0000-0000-000000000001',
   'event_manager', 'Can manage alert definitions and work monitoring alerts'),
  ('a3000000-0000-0000-0000-000000000018',
   'a0000000-0000-0000-0000-000000000001',
   'data_manager', 'Can run retention jobs on allowlisted records'),
  ('a3000000-0000-0000-0000-000000000019',
   'a0000000-0000-0000-0000-000000000001',
   'checklist_admin', 'Can manage checklist templates for incidents and changes'),
  ('a3000000-0000-0000-0000-00000000001a',
   'a0000000-0000-0000-0000-000000000001',
   'on_call_admin', 'Can manage on-call rota shifts for assignment groups'),
  ('a3000000-0000-0000-0000-00000000001b',
   'a0000000-0000-0000-0000-000000000001',
   'on_call', 'Can view the on-call rota and be scheduled for shifts'),
  ('a3000000-0000-0000-0000-00000000001c',
   'a0000000-0000-0000-0000-000000000001',
   'incident_read', 'Read-only access to incidents'),
  ('a3000000-0000-0000-0000-00000000001d',
   'a0000000-0000-0000-0000-000000000001',
   'incident_manager', 'Manage incident properties and work incidents');

-- Demo company
INSERT INTO companies (
  id, tenant_id, name, code, website, phone, street, city, state, zip, country, is_active
) VALUES (
  'a4000000-0000-0000-0000-000000000001',
  'a0000000-0000-0000-0000-000000000001',
  'Acme Corp',
  'ACME',
  'https://acme.local',
  '+41 20 555 0100',
  'Main Street 1',
  'Zurich',
  'ZH',
  '8001',
  'Switzerland',
  true
);

-- Demo locations
INSERT INTO locations (id, tenant_id, name, code, country, state, city, zip, street, company_id, description) VALUES
  ('1a000000-0000-0000-0000-000000000001',
   'a0000000-0000-0000-0000-000000000001',
   'Zurich HQ', 'ZRH-HQ', 'Switzerland', 'ZH', 'Zurich', '8001', 'Main Street 1',
   'a4000000-0000-0000-0000-000000000001', 'Headquarters and primary data centre'),
  ('1a000000-0000-0000-0000-000000000002',
   'a0000000-0000-0000-0000-000000000001',
   'Geneva Office', 'GVA-01', 'Switzerland', 'GE', 'Geneva', '1201', 'Rue du Rhone 12',
   'a4000000-0000-0000-0000-000000000001', 'Sales office'),
  ('1a000000-0000-0000-0000-000000000003',
   'a0000000-0000-0000-0000-000000000001',
   'Remote', 'REMOTE', 'Switzerland', NULL, NULL, NULL, NULL,
   'a4000000-0000-0000-0000-000000000001', 'Home and travelling staff');

-- Demo users (passwords: admin123 - bcrypt hash)
INSERT INTO users (
  id, tenant_id, user_id, email, password_hash,
  first_name, last_name, display_name, title,
  phone, mobile, location, timezone, time_format, date_format,
  employee_type, company, preferred_language,
  start_date, department_id, cost_center_id
) VALUES
  ('b0000000-0000-0000-0000-000000000001',
   'a0000000-0000-0000-0000-000000000001',
   'EMP001', 'admin@acme.local',
   '$2b$10$WI5eBebgKFrYIXgHEKUdF.X7ogfJWMaDkLg7UUOb2paF8sUAjxf4y',
   'Alex', 'Administrator', 'Admin User', 'IT Director',
  '+4120 555 0100', '+41 6 1234 5678', 'Zurich HQ', 'Europe/Zurich', '24h', 'DD.MM.YYYY',
   'employee', 'a4000000-0000-0000-0000-000000000001', 'en',
   '2020-01-15',
   'a1000000-0000-0000-0000-000000000001',
   'a2000000-0000-0000-0000-000000000001'),
  ('b0000000-0000-0000-0000-000000000002',
   'a0000000-0000-0000-0000-000000000001',
   'EMP002', 'fulfiller@acme.local',
   '$2b$10$WI5eBebgKFrYIXgHEKUdF.X7ogfJWMaDkLg7UUOb2paF8sUAjxf4y',
   'Sam', 'Support', 'IT Support Agent', 'IT Support Engineer',
  '+41 20 555 0101', '+41 6 2345 6789', 'Zurich HQ', 'Europe/Zurich', '24h', 'DD.MM.YYYY',
   'employee', 'a4000000-0000-0000-0000-000000000001', 'en',
   '2021-06-01',
   'a1000000-0000-0000-0000-000000000001',
   'a2000000-0000-0000-0000-000000000001'),
  ('b0000000-0000-0000-0000-000000000003',
   'a0000000-0000-0000-0000-000000000001',
   'EMP003', 'user@acme.local',
   '$2b$10$WI5eBebgKFrYIXgHEKUdF.X7ogfJWMaDkLg7UUOb2paF8sUAjxf4y',
   'Jane', 'Employee', 'Jane Employee', 'Software Engineer',
  '+41 20 555 0102', '+41 6 3456 7890', 'Zurich Office', 'Europe/Zurich', '24h', 'DD.MM.YYYY',
   'employee', 'a4000000-0000-0000-0000-000000000001', 'en',
   '2022-03-15',
   'a1000000-0000-0000-0000-000000000002',
   'a2000000-0000-0000-0000-000000000002'),
  ('b0000000-0000-0000-0000-000000000004',
   'a0000000-0000-0000-0000-000000000001',
   'EMP004', 'knowledge@acme.local',
   '$2b$10$WI5eBebgKFrYIXgHEKUdF.X7ogfJWMaDkLg7UUOb2paF8sUAjxf4y',
   'Kim', 'Knowledge', 'Knowledge Editor', 'Knowledge Manager',
  '+41 20 555 0103', '+41 6 4567 8901', 'Zurich HQ', 'Europe/Zurich', '24h', 'DD.MM.YYYY',
   'employee', 'a4000000-0000-0000-0000-000000000001', 'en',
   '2023-01-10',
   'a1000000-0000-0000-0000-000000000001',
   'a2000000-0000-0000-0000-000000000001'),
  ('b0000000-0000-0000-0000-000000000005',
   'a0000000-0000-0000-0000-000000000001',
   'EMP005', 'network@acme.local',
   '$2b$10$WI5eBebgKFrYIXgHEKUdF.X7ogfJWMaDkLg7UUOb2paF8sUAjxf4y',
   'Nina', 'Network', 'Network Engineer', 'Senior Network Engineer',
  '+41 20 555 0104', '+41 6 5678 9012', 'Zurich HQ', 'Europe/Zurich', '24h', 'DD.MM.YYYY',
   'employee', 'a4000000-0000-0000-0000-000000000001', 'en',
   '2021-09-01',
   'a1000000-0000-0000-0000-000000000001',
   'a2000000-0000-0000-0000-000000000001'),
  ('b0000000-0000-0000-0000-000000000006',
   'a0000000-0000-0000-0000-000000000001',
   'EMP006', 'dba@acme.local',
   '$2b$10$WI5eBebgKFrYIXgHEKUdF.X7ogfJWMaDkLg7UUOb2paF8sUAjxf4y',
   'Omar', 'Database', 'Database Administrator', 'Senior DBA',
  '+41 20 555 0105', '+41 6 6789 0123', 'Zurich HQ', 'Europe/Zurich', '24h', 'DD.MM.YYYY',
   'employee', 'a4000000-0000-0000-0000-000000000001', 'en',
   '2020-11-15',
   'a1000000-0000-0000-0000-000000000001',
   'a2000000-0000-0000-0000-000000000001'),
  ('b0000000-0000-0000-0000-000000000007',
   'a0000000-0000-0000-0000-000000000001',
   'EMP007', 'appsupport@acme.local',
   '$2b$10$WI5eBebgKFrYIXgHEKUdF.X7ogfJWMaDkLg7UUOb2paF8sUAjxf4y',
   'Paula', 'Apps', 'Application Support Analyst', 'Application Support Lead',
  '+41 20 555 0106', '+41 6 7890 1234', 'Zurich HQ', 'Europe/Zurich', '24h', 'DD.MM.YYYY',
   'employee', 'a4000000-0000-0000-0000-000000000001', 'en',
   '2022-07-01',
   'a1000000-0000-0000-0000-000000000001',
   'a2000000-0000-0000-0000-000000000001'),
  ('b0000000-0000-0000-0000-000000000008',
   'a0000000-0000-0000-0000-000000000001',
   'EMP008', 'changemgr@acme.local',
   '$2b$10$WI5eBebgKFrYIXgHEKUdF.X7ogfJWMaDkLg7UUOb2paF8sUAjxf4y',
   'Chris', 'Change', 'Change Manager', 'IT Change Manager',
  '+41 20 555 0107', '+41 6 8901 2345', 'Zurich HQ', 'Europe/Zurich', '24h', 'DD.MM.YYYY',
   'employee', 'a4000000-0000-0000-0000-000000000001', 'en',
   '2019-04-01',
   'a1000000-0000-0000-0000-000000000001',
   'a2000000-0000-0000-0000-000000000001'),
  ('b0000000-0000-0000-0000-000000000009',
   'a0000000-0000-0000-0000-000000000001',
   'EMP009', 'sales@acme.local',
   '$2b$10$WI5eBebgKFrYIXgHEKUdF.X7ogfJWMaDkLg7UUOb2paF8sUAjxf4y',
   'Sara', 'Sales', 'Sara Sales', 'Account Executive',
  '+41 20 555 0108', '+41 6 9012 3456', 'Geneva Office', 'Europe/Zurich', '24h', 'DD.MM.YYYY',
   'employee', 'a4000000-0000-0000-0000-000000000001', 'en',
   '2023-05-20',
   'a1000000-0000-0000-0000-000000000005',
   'a2000000-0000-0000-0000-000000000005'),
  ('b0000000-0000-0000-0000-000000000010',
   'a0000000-0000-0000-0000-000000000001',
   'EMP010', 'finance@acme.local',
   '$2b$10$WI5eBebgKFrYIXgHEKUdF.X7ogfJWMaDkLg7UUOb2paF8sUAjxf4y',
   'Felix', 'Finance', 'Felix Finance', 'Financial Analyst',
  '+41 20 555 0109', '+41 6 0123 4567', 'Zurich HQ', 'Europe/Zurich', '24h', 'DD.MM.YYYY',
   'employee', 'a4000000-0000-0000-0000-000000000001', 'en',
   '2021-02-10',
   'a1000000-0000-0000-0000-000000000003',
   'a2000000-0000-0000-0000-000000000003');

-- Set manager relationships (fulfiller and user report to admin)
UPDATE users SET manager_id = 'b0000000-0000-0000-0000-000000000001'
WHERE id IN (
  'b0000000-0000-0000-0000-000000000002',
  'b0000000-0000-0000-0000-000000000003',
  'b0000000-0000-0000-0000-000000000004',
  'b0000000-0000-0000-0000-000000000005',
  'b0000000-0000-0000-0000-000000000006',
  'b0000000-0000-0000-0000-000000000007',
  'b0000000-0000-0000-0000-000000000008'
);
UPDATE users SET manager_id = 'b0000000-0000-0000-0000-000000000002'
WHERE id IN ('b0000000-0000-0000-0000-000000000009', 'b0000000-0000-0000-0000-000000000010');

UPDATE departments SET
  cost_center_id = CASE id
    WHEN 'a1000000-0000-0000-0000-000000000001' THEN 'a2000000-0000-0000-0000-000000000001'::uuid
    WHEN 'a1000000-0000-0000-0000-000000000002' THEN 'a2000000-0000-0000-0000-000000000002'::uuid
    WHEN 'a1000000-0000-0000-0000-000000000003' THEN 'a2000000-0000-0000-0000-000000000003'::uuid
    WHEN 'a1000000-0000-0000-0000-000000000004' THEN 'a2000000-0000-0000-0000-000000000004'::uuid
    WHEN 'a1000000-0000-0000-0000-000000000005' THEN 'a2000000-0000-0000-0000-000000000005'::uuid
  END,
  manager_id = CASE id
    WHEN 'a1000000-0000-0000-0000-000000000001' THEN 'b0000000-0000-0000-0000-000000000001'::uuid
    WHEN 'a1000000-0000-0000-0000-000000000002' THEN 'b0000000-0000-0000-0000-000000000003'::uuid
    WHEN 'a1000000-0000-0000-0000-000000000003' THEN 'b0000000-0000-0000-0000-000000000010'::uuid
    WHEN 'a1000000-0000-0000-0000-000000000005' THEN 'b0000000-0000-0000-0000-000000000009'::uuid
    ELSE manager_id
  END
WHERE tenant_id = 'a0000000-0000-0000-0000-000000000001';

UPDATE cost_centers SET responsible_user_id = CASE id
  WHEN 'a2000000-0000-0000-0000-000000000001' THEN 'b0000000-0000-0000-0000-000000000001'::uuid
  WHEN 'a2000000-0000-0000-0000-000000000002' THEN 'b0000000-0000-0000-0000-000000000003'::uuid
  WHEN 'a2000000-0000-0000-0000-000000000003' THEN 'b0000000-0000-0000-0000-000000000010'::uuid
  WHEN 'a2000000-0000-0000-0000-000000000005' THEN 'b0000000-0000-0000-0000-000000000009'::uuid
  ELSE responsible_user_id
END
WHERE tenant_id = 'a0000000-0000-0000-0000-000000000001';

-- Assign roles to demo users
INSERT INTO user_roles (tenant_id, user_id, role_id, granted_by) VALUES
  -- Admin gets admin + approver + asset_manager + configuration_manager
  ('a0000000-0000-0000-0000-000000000001',
   'b0000000-0000-0000-0000-000000000001',
   'a3000000-0000-0000-0000-000000000001', NULL),
  ('a0000000-0000-0000-0000-000000000001',
   'b0000000-0000-0000-0000-000000000001',
   'a3000000-0000-0000-0000-000000000004', NULL),
  ('a0000000-0000-0000-0000-000000000001',
   'b0000000-0000-0000-0000-000000000001',
   'a3000000-0000-0000-0000-000000000005', NULL),
  ('a0000000-0000-0000-0000-000000000001',
   'b0000000-0000-0000-0000-000000000001',
   'a3000000-0000-0000-0000-000000000006', NULL),
  ('a0000000-0000-0000-0000-000000000001',
   'b0000000-0000-0000-0000-000000000001',
   'a3000000-0000-0000-0000-000000000008', NULL),
  ('a0000000-0000-0000-0000-000000000001',
   'b0000000-0000-0000-0000-000000000001',
   'a3000000-0000-0000-0000-000000000011', NULL),
  ('a0000000-0000-0000-0000-000000000001',
   'b0000000-0000-0000-0000-000000000001',
   'a3000000-0000-0000-0000-000000000015', NULL),
  ('a0000000-0000-0000-0000-000000000001',
   'b0000000-0000-0000-0000-000000000001',
   'a3000000-0000-0000-0000-00000000001a', NULL),
  -- Fulfiller gets fulfiller + user + on_call
  ('a0000000-0000-0000-0000-000000000001',
   'b0000000-0000-0000-0000-000000000002',
   'a3000000-0000-0000-0000-000000000002', NULL),
  ('a0000000-0000-0000-0000-000000000001',
   'b0000000-0000-0000-0000-000000000002',
   'a3000000-0000-0000-0000-000000000003', NULL),
  ('a0000000-0000-0000-0000-000000000001',
   'b0000000-0000-0000-0000-000000000002',
   'a3000000-0000-0000-0000-00000000001b', NULL),
  -- Jane Employee gets user
  ('a0000000-0000-0000-0000-000000000001',
   'b0000000-0000-0000-0000-000000000003',
   'a3000000-0000-0000-0000-000000000003', NULL),
  -- Knowledge Editor gets user + knowledge
  ('a0000000-0000-0000-0000-000000000001',
   'b0000000-0000-0000-0000-000000000004',
   'a3000000-0000-0000-0000-000000000003', NULL),
  ('a0000000-0000-0000-0000-000000000001',
   'b0000000-0000-0000-0000-000000000004',
   'a3000000-0000-0000-0000-000000000011', NULL),
  -- Network engineer gets fulfiller + user
  ('a0000000-0000-0000-0000-000000000001',
   'b0000000-0000-0000-0000-000000000005',
   'a3000000-0000-0000-0000-000000000002', NULL),
  ('a0000000-0000-0000-0000-000000000001',
   'b0000000-0000-0000-0000-000000000005',
   'a3000000-0000-0000-0000-000000000003', NULL),
  -- DBA gets fulfiller + user
  ('a0000000-0000-0000-0000-000000000001',
   'b0000000-0000-0000-0000-000000000006',
   'a3000000-0000-0000-0000-000000000002', NULL),
  ('a0000000-0000-0000-0000-000000000001',
   'b0000000-0000-0000-0000-000000000006',
   'a3000000-0000-0000-0000-000000000003', NULL),
  -- Application support gets fulfiller + user
  ('a0000000-0000-0000-0000-000000000001',
   'b0000000-0000-0000-0000-000000000007',
   'a3000000-0000-0000-0000-000000000002', NULL),
  ('a0000000-0000-0000-0000-000000000001',
   'b0000000-0000-0000-0000-000000000007',
   'a3000000-0000-0000-0000-000000000003', NULL),
  -- Change manager gets change_manager + fulfiller + user
  ('a0000000-0000-0000-0000-000000000001',
   'b0000000-0000-0000-0000-000000000008',
   'a3000000-0000-0000-0000-000000000008', NULL),
  ('a0000000-0000-0000-0000-000000000001',
   'b0000000-0000-0000-0000-000000000008',
   'a3000000-0000-0000-0000-000000000002', NULL),
  ('a0000000-0000-0000-0000-000000000001',
   'b0000000-0000-0000-0000-000000000008',
   'a3000000-0000-0000-0000-000000000003', NULL),
  -- End users
  ('a0000000-0000-0000-0000-000000000001',
   'b0000000-0000-0000-0000-000000000009',
   'a3000000-0000-0000-0000-000000000003', NULL),
  ('a0000000-0000-0000-0000-000000000001',
   'b0000000-0000-0000-0000-000000000010',
   'a3000000-0000-0000-0000-000000000003', NULL);

-- Demo processes
INSERT INTO processes (id, tenant_id, name, description) VALUES
  ('a4000000-0000-0000-0000-000000000001',
   'a0000000-0000-0000-0000-000000000001',
   'Incident Management', 'Restore normal service as quickly as possible'),
  ('a4000000-0000-0000-0000-000000000002',
   'a0000000-0000-0000-0000-000000000001',
   'Change Management', 'Control the lifecycle of all changes'),
  ('a4000000-0000-0000-0000-000000000003',
   'a0000000-0000-0000-0000-000000000001',
   'Problem Management', 'Prevent incidents and minimize impact of unavoidable ones'),
  ('a4000000-0000-0000-0000-000000000004',
   'a0000000-0000-0000-0000-000000000001',
   'Request Fulfillment', 'Manage the lifecycle of service requests'),
  ('a4000000-0000-0000-0000-000000000005',
   'a0000000-0000-0000-0000-000000000001',
   'Asset Management', 'Manage the lifecycle of IT assets');

-- Demo assignment groups
INSERT INTO assignment_groups (id, tenant_id, name, description, manager_id, cost_center_id) VALUES
  ('a5000000-0000-0000-0000-000000000001',
   'a0000000-0000-0000-0000-000000000001',
   'Service Desk', 'Front-line IT support',
   'b0000000-0000-0000-0000-000000000001',
   'a2000000-0000-0000-0000-000000000001'),
  ('a5000000-0000-0000-0000-000000000002',
   'a0000000-0000-0000-0000-000000000001',
   'Network Operations', 'Network infrastructure team',
   'b0000000-0000-0000-0000-000000000001',
   'a2000000-0000-0000-0000-000000000001'),
  ('a5000000-0000-0000-0000-000000000003',
   'a0000000-0000-0000-0000-000000000001',
   'Application Support', 'Business application support and troubleshooting',
   'b0000000-0000-0000-0000-000000000007',
   'a2000000-0000-0000-0000-000000000001'),
  ('a5000000-0000-0000-0000-000000000004',
   'a0000000-0000-0000-0000-000000000001',
   'Database Administration', 'Database operations and performance',
   'b0000000-0000-0000-0000-000000000006',
   'a2000000-0000-0000-0000-000000000001'),
  ('a5000000-0000-0000-0000-000000000005',
   'a0000000-0000-0000-0000-000000000001',
   'Security Operations', 'Security monitoring and incident response',
   'b0000000-0000-0000-0000-000000000001',
   'a2000000-0000-0000-0000-000000000001'),
  ('a5000000-0000-0000-0000-000000000006',
   'a0000000-0000-0000-0000-000000000001',
   'Infrastructure & Hosting', 'Servers, virtualization, and cloud platforms',
   'b0000000-0000-0000-0000-000000000001',
   'a2000000-0000-0000-0000-000000000001');

UPDATE assignment_groups SET
  ola_response_hours = CASE name
    WHEN 'Service Desk' THEN 4
    WHEN 'Network Operations' THEN 2
    WHEN 'Application Support' THEN 4
    WHEN 'Database Administration' THEN 2
    WHEN 'Security Operations' THEN 1
    WHEN 'Infrastructure & Hosting' THEN 4
  END,
  ola_resolution_hours = CASE name
    WHEN 'Service Desk' THEN 24
    WHEN 'Network Operations' THEN 8
    WHEN 'Application Support' THEN 16
    WHEN 'Database Administration' THEN 8
    WHEN 'Security Operations' THEN 4
    WHEN 'Infrastructure & Hosting' THEN 16
  END
WHERE tenant_id = 'a0000000-0000-0000-0000-000000000001';

-- Assignment group members
INSERT INTO assignment_group_members (tenant_id, group_id, user_id) VALUES
  ('a0000000-0000-0000-0000-000000000001',
   'a5000000-0000-0000-0000-000000000001',
   'b0000000-0000-0000-0000-000000000001'),
  ('a0000000-0000-0000-0000-000000000001',
   'a5000000-0000-0000-0000-000000000001',
   'b0000000-0000-0000-0000-000000000002'),
  ('a0000000-0000-0000-0000-000000000001',
   'a5000000-0000-0000-0000-000000000001',
   'b0000000-0000-0000-0000-000000000007'),
  ('a0000000-0000-0000-0000-000000000001',
   'a5000000-0000-0000-0000-000000000002',
   'b0000000-0000-0000-0000-000000000002'),
  ('a0000000-0000-0000-0000-000000000001',
   'a5000000-0000-0000-0000-000000000002',
   'b0000000-0000-0000-0000-000000000005'),
  ('a0000000-0000-0000-0000-000000000001',
   'a5000000-0000-0000-0000-000000000003',
   'b0000000-0000-0000-0000-000000000007'),
  ('a0000000-0000-0000-0000-000000000001',
   'a5000000-0000-0000-0000-000000000003',
   'b0000000-0000-0000-0000-000000000002'),
  ('a0000000-0000-0000-0000-000000000001',
   'a5000000-0000-0000-0000-000000000004',
   'b0000000-0000-0000-0000-000000000006'),
  ('a0000000-0000-0000-0000-000000000001',
   'a5000000-0000-0000-0000-000000000005',
   'b0000000-0000-0000-0000-000000000001'),
  ('a0000000-0000-0000-0000-000000000001',
   'a5000000-0000-0000-0000-000000000005',
   'b0000000-0000-0000-0000-000000000005'),
  ('a0000000-0000-0000-0000-000000000001',
   'a5000000-0000-0000-0000-000000000006',
   'b0000000-0000-0000-0000-000000000001'),
  ('a0000000-0000-0000-0000-000000000001',
   'a5000000-0000-0000-0000-000000000006',
   'b0000000-0000-0000-0000-000000000006'),
  ('a0000000-0000-0000-0000-000000000001',
   'a5000000-0000-0000-0000-000000000006',
   'b0000000-0000-0000-0000-000000000005');

-- Assignment group processes
INSERT INTO assignment_group_processes (tenant_id, group_id, process_id) VALUES
  ('a0000000-0000-0000-0000-000000000001',
   'a5000000-0000-0000-0000-000000000001',
   'a4000000-0000-0000-0000-000000000001'),
  ('a0000000-0000-0000-0000-000000000001',
   'a5000000-0000-0000-0000-000000000001',
   'a4000000-0000-0000-0000-000000000003'),
  ('a0000000-0000-0000-0000-000000000001',
   'a5000000-0000-0000-0000-000000000001',
   'a4000000-0000-0000-0000-000000000004'),
  ('a0000000-0000-0000-0000-000000000001',
   'a5000000-0000-0000-0000-000000000002',
   'a4000000-0000-0000-0000-000000000001'),
  ('a0000000-0000-0000-0000-000000000001',
   'a5000000-0000-0000-0000-000000000002',
   'a4000000-0000-0000-0000-000000000002'),
  ('a0000000-0000-0000-0000-000000000001',
   'a5000000-0000-0000-0000-000000000003',
   'a4000000-0000-0000-0000-000000000001'),
  ('a0000000-0000-0000-0000-000000000001',
   'a5000000-0000-0000-0000-000000000003',
   'a4000000-0000-0000-0000-000000000004'),
  ('a0000000-0000-0000-0000-000000000001',
   'a5000000-0000-0000-0000-000000000004',
   'a4000000-0000-0000-0000-000000000001'),
  ('a0000000-0000-0000-0000-000000000001',
   'a5000000-0000-0000-0000-000000000005',
   'a4000000-0000-0000-0000-000000000001'),
  ('a0000000-0000-0000-0000-000000000001',
   'a5000000-0000-0000-0000-000000000006',
   'a4000000-0000-0000-0000-000000000001');

-- Demo services (IT/business)
INSERT INTO services (id, tenant_id, name, description) VALUES
  ('a6000000-0000-0000-0000-000000000001',
   'a0000000-0000-0000-0000-000000000001',
   'Email Service', 'Corporate email and calendar system'),
  ('a6000000-0000-0000-0000-000000000002',
   'a0000000-0000-0000-0000-000000000001',
   'VPN', 'Virtual private network for remote access'),
  ('a6000000-0000-0000-0000-000000000003',
   'a0000000-0000-0000-0000-000000000001',
   'SAP ERP', 'Enterprise resource planning system'),
  ('a6000000-0000-0000-0000-000000000004',
   'a0000000-0000-0000-0000-000000000001',
   'Corporate Network', 'LAN/WAN infrastructure'),
  ('a6000000-0000-0000-0000-000000000005',
   'a0000000-0000-0000-0000-000000000001',
   'File Storage', 'Network file shares and cloud storage');

-- Service categories
INSERT INTO service_categories (id, tenant_id, name, description, icon, sort_order) VALUES
  ('c0000000-0000-0000-0000-000000000001',
   'a0000000-0000-0000-0000-000000000001',
   'Hardware', 'Laptops, monitors, peripherals', 'laptop', 1),
  ('c0000000-0000-0000-0000-000000000002',
   'a0000000-0000-0000-0000-000000000001',
   'Software', 'Applications and licenses', 'code', 2),
  ('c0000000-0000-0000-0000-000000000003',
   'a0000000-0000-0000-0000-000000000001',
   'Access & Accounts', 'Access requests and account management', 'key', 3),
  ('c0000000-0000-0000-0000-000000000004',
   'a0000000-0000-0000-0000-000000000001',
   'General IT', 'General IT support', 'headset', 4);

-- Service items
INSERT INTO service_items (id, tenant_id, category_id, name, short_description, form_schema, approval_required, sla_hours) VALUES
  ('d0000000-0000-0000-0000-000000000001',
   'a0000000-0000-0000-0000-000000000001',
   'c0000000-0000-0000-0000-000000000001',
   'New Laptop',
   'Request a new laptop for work',
   '{"fields": [
     {"name": "os_preference", "label": "Operating System", "type": "select", "required": true, "options": ["Windows 11", "macOS", "Linux (Ubuntu)"]},
     {"name": "reason", "label": "Business Justification", "type": "textarea", "required": true},
     {"name": "urgency", "label": "Urgency", "type": "select", "required": true, "options": ["Standard (2 weeks)", "Expedited (1 week)", "Emergency (2 days)"]}
   ]}',
   true, 336),
  ('d0000000-0000-0000-0000-000000000002',
   'a0000000-0000-0000-0000-000000000001',
   'c0000000-0000-0000-0000-000000000002',
   'Software Installation',
   'Request installation of approved software',
   '{"fields": [
     {"name": "software_name", "label": "Software Name", "type": "text", "required": true},
     {"name": "version", "label": "Version (if specific)", "type": "text", "required": false},
     {"name": "license_key", "label": "License Key (if you have one)", "type": "text", "required": false}
   ]}',
   false, 24),
  ('d0000000-0000-0000-0000-000000000003',
   'a0000000-0000-0000-0000-000000000001',
   'c0000000-0000-0000-0000-000000000003',
   'New User Account',
   'Create accounts for a new employee',
   '{"fields": [
     {"name": "employee_name", "label": "Employee Full Name", "type": "text", "required": true},
     {"name": "department", "label": "Department", "type": "select", "required": true, "options": ["Engineering", "Sales", "Marketing", "Finance", "HR", "Operations"]},
     {"name": "start_date", "label": "Start Date", "type": "date", "required": true},
     {"name": "systems", "label": "Systems Needed", "type": "multiselect", "required": true, "options": ["Email", "Slack", "GitHub", "Jira", "AWS Console", "VPN"]}
   ]}',
   true, 48),
  ('d0000000-0000-0000-0000-000000000004',
   'a0000000-0000-0000-0000-000000000001',
   'c0000000-0000-0000-0000-000000000004',
   'General IT Help',
   'Get help with any IT issue',
   '{"fields": [
     {"name": "issue_description", "label": "Describe your issue", "type": "textarea", "required": true},
     {"name": "asset_tag", "label": "Asset Tag (if applicable)", "type": "text", "required": false}
   ]}',
   false, 8),
  ('d0000000-0000-0000-0000-000000000005',
   'a0000000-0000-0000-0000-000000000001',
   'c0000000-0000-0000-0000-000000000003',
   'Add User To Support Group',
   'Request membership in a support assignment group',
   '{"fields": [
     {"name": "target_user_id", "label": "User", "type": "user_ref", "required": true},
     {"name": "target_group_name", "label": "Support Group", "type": "select", "required": true, "options": ["Service Desk", "Network Operations"]},
     {"name": "reason", "label": "Business Justification", "type": "textarea", "required": true}
   ]}',
   true, 24);

-- CMDB CI CLASSES (SEED)
-- Vendor-neutral hierarchy for internal IT, MSPs, and small enterprises.
-- Shared fields live on the parent (hardware identity, computer capacity, software version).
-- Vendor, hypervisor, and database engine are attribute values, not classes.
-- Parents are inserted before children so the parent_class foreign key can be checked per row.
INSERT INTO ci_classes (id, tenant_id, name, display_name, description, parent_class, attributes, icon, is_active) VALUES
  ('e0000000-0000-0000-0000-000000000010',
   'a0000000-0000-0000-0000-000000000001',
   'configuration_item', 'Configuration Item',
   'Root of the configuration model. Every other class extends this.',
   NULL, '{}', 'other', true),
  ('e0000000-0000-0000-0000-000000000011',
   'a0000000-0000-0000-0000-000000000001',
   'hardware', 'Hardware',
   'Physical equipment. Manufacturer and asset identity live here.',
   'e0000000-0000-0000-0000-000000000010',
   '{"manufacturer": {"type": "string"}, "model": {"type": "string"}, "serial_number": {"type": "string"}, "asset_tag": {"type": "string"}}',
   'server', true),
  ('e0000000-0000-0000-0000-000000000014',
   'a0000000-0000-0000-0000-000000000001',
   'software', 'Software',
   'Installed or hosted software. Version is shared by every software class.',
   'e0000000-0000-0000-0000-000000000010',
   '{"version": {"type": "string"}}',
   'globe', true),
  ('e0000000-0000-0000-0000-000000000012',
   'a0000000-0000-0000-0000-000000000001',
   'computer', 'Computer',
   'A machine that runs an operating system, physical or virtual.',
   'e0000000-0000-0000-0000-000000000011',
   '{"os": {"type": "string"}, "cpu_cores": {"type": "integer"}, "ram_gb": {"type": "integer"}}',
   'laptop', true),
  ('e0000000-0000-0000-0000-000000000013',
   'a0000000-0000-0000-0000-000000000001',
   'network_gear', 'Network Gear',
   'Network equipment. Product line and vendor stay in attributes, not separate classes.',
   'e0000000-0000-0000-0000-000000000011',
   '{"ip_address": {"type": "string"}, "firmware_version": {"type": "string"}}',
   'wifi', true),
  ('e0000000-0000-0000-0000-000000000001',
   'a0000000-0000-0000-0000-000000000001',
   'server', 'Server',
   'Physical or virtual server. Operating system and capacity are inherited from Computer.',
   'e0000000-0000-0000-0000-000000000012',
   '{"ip_address": {"type": "string"}}',
   'server', true),
  ('e0000000-0000-0000-0000-000000000015',
   'a0000000-0000-0000-0000-000000000001',
   'virtual_machine', 'Virtual Machine',
   'Virtual machine. The hypervisor product is an attribute, not a class.',
   'e0000000-0000-0000-0000-000000000012',
   '{"ip_address": {"type": "string"}, "virtualization": {"type": "string"}}',
   'cloud', true),
  ('e0000000-0000-0000-0000-000000000005',
   'a0000000-0000-0000-0000-000000000001',
   'laptop', 'Laptop',
   'End-user laptop. Asset identity and operating system are inherited.',
   'e0000000-0000-0000-0000-000000000012',
   '{"procurement_order_id": {"type": "string"}}',
   'laptop', true),
  ('e0000000-0000-0000-0000-000000000016',
   'a0000000-0000-0000-0000-000000000001',
   'desktop', 'Desktop',
   'Desktop workstation.',
   'e0000000-0000-0000-0000-000000000012',
   '{}', 'monitor', true),
  ('e0000000-0000-0000-0000-000000000017',
   'a0000000-0000-0000-0000-000000000001',
   'handheld', 'Handheld',
   'Phone or tablet. The device maker is an attribute, not a class.',
   'e0000000-0000-0000-0000-000000000012',
   '{"phone_number": {"type": "string"}}',
   'phone', true),
  ('e0000000-0000-0000-0000-000000000004',
   'a0000000-0000-0000-0000-000000000001',
   'network_device', 'Network Device',
   'Network node that does not fit a more specific class such as router, switch, or firewall.',
   'e0000000-0000-0000-0000-000000000013',
   '{"device_type": {"type": "string"}}',
   'wifi', true),
  ('e0000000-0000-0000-0000-000000000018',
   'a0000000-0000-0000-0000-000000000001',
   'router', 'Router',
   'IP router.',
   'e0000000-0000-0000-0000-000000000013',
   '{}', 'wifi', true),
  ('e0000000-0000-0000-0000-000000000019',
   'a0000000-0000-0000-0000-000000000001',
   'switch', 'Switch',
   'Network switch.',
   'e0000000-0000-0000-0000-000000000013',
   '{}', 'wifi', true),
  ('e0000000-0000-0000-0000-000000000020',
   'a0000000-0000-0000-0000-000000000001',
   'firewall', 'Firewall',
   'Network firewall. Vendor and model are attributes.',
   'e0000000-0000-0000-0000-000000000013',
   '{}', 'wifi', true),
  ('e0000000-0000-0000-0000-000000000021',
   'a0000000-0000-0000-0000-000000000001',
   'load_balancer', 'Load Balancer',
   'Load balancer. The product name is an attribute.',
   'e0000000-0000-0000-0000-000000000013',
   '{}', 'wifi', true),
  ('e0000000-0000-0000-0000-000000000022',
   'a0000000-0000-0000-0000-000000000001',
   'wireless_access_point', 'Wireless Access Point',
   'Wireless access point.',
   'e0000000-0000-0000-0000-000000000013',
   '{}', 'wifi', true),
  ('e0000000-0000-0000-0000-000000000023',
   'a0000000-0000-0000-0000-000000000001',
   'printer', 'Printer',
   'Printer or multifunction device.',
   'e0000000-0000-0000-0000-000000000011',
   '{"printer_type": {"type": "string"}}',
   'printer', true),
  ('e0000000-0000-0000-0000-000000000024',
   'a0000000-0000-0000-0000-000000000001',
   'storage_device', 'Storage Device',
   'Disk array or other storage system.',
   'e0000000-0000-0000-0000-000000000011',
   '{"capacity_gb": {"type": "integer"}}',
   'storage', true),
  ('e0000000-0000-0000-0000-000000000025',
   'a0000000-0000-0000-0000-000000000001',
   'display', 'Display',
   'Monitor or other display device.',
   'e0000000-0000-0000-0000-000000000011',
   '{"size_inches": {"type": "number"}}',
   'monitor', true),
  ('e0000000-0000-0000-0000-000000000026',
   'a0000000-0000-0000-0000-000000000001',
   'unclassified_hardware', 'Unclassified Hardware',
   'Hardware that cannot be classified yet.',
   'e0000000-0000-0000-0000-000000000011',
   '{}', 'other', true),
  ('e0000000-0000-0000-0000-000000000031',
   'a0000000-0000-0000-0000-000000000001',
   'rack', 'Rack',
   'Equipment rack.',
   'e0000000-0000-0000-0000-000000000011',
   '{"units": {"type": "integer"}}',
   'storage', true),
  ('e0000000-0000-0000-0000-000000000002',
   'a0000000-0000-0000-0000-000000000001',
   'application', 'Application',
   'Software application. Version is inherited from Software.',
   'e0000000-0000-0000-0000-000000000014',
   '{"language": {"type": "string"}, "port": {"type": "integer"}, "url": {"type": "string"}}',
   'globe', true),
  ('e0000000-0000-0000-0000-000000000003',
   'a0000000-0000-0000-0000-000000000001',
   'database', 'Database',
   'Database instance. The engine name is an attribute, not a separate class.',
   'e0000000-0000-0000-0000-000000000014',
   '{"engine": {"type": "string"}, "port": {"type": "integer"}, "max_connections": {"type": "integer"}}',
   'database', true),
  ('e0000000-0000-0000-0000-000000000027',
   'a0000000-0000-0000-0000-000000000001',
   'api', 'API',
   'An API exposed by an application. Gateway products are not separate classes.',
   'e0000000-0000-0000-0000-000000000014',
   '{"base_url": {"type": "string"}}',
   'globe', true),
  ('e0000000-0000-0000-0000-000000000028',
   'a0000000-0000-0000-0000-000000000001',
   'business_service', 'Business Service',
   'Business or technical service tracked for dependency and impact. This is not a catalog item.',
   'e0000000-0000-0000-0000-000000000010',
   '{"tier": {"type": "string"}}',
   'other', true),
  ('e0000000-0000-0000-0000-000000000029',
   'a0000000-0000-0000-0000-000000000001',
   'cluster', 'Cluster',
   'Group of nodes that provide one function.',
   'e0000000-0000-0000-0000-000000000010',
   '{"node_count": {"type": "integer"}}',
   'server', true),
  ('e0000000-0000-0000-0000-000000000030',
   'a0000000-0000-0000-0000-000000000001',
   'certificate', 'Certificate',
   'X.509 certificate tracked as a configuration item.',
   'e0000000-0000-0000-0000-000000000010',
   '{"subject": {"type": "string"}, "issuer": {"type": "string"}, "expires_on": {"type": "string"}}',
   'other', true),
  ('e0000000-0000-0000-0000-000000000032',
   'a0000000-0000-0000-0000-000000000001',
   'ip_network', 'IP Network',
   'IP subnet or VLAN.',
   'e0000000-0000-0000-0000-000000000010',
   '{"cidr": {"type": "string"}, "vlan": {"type": "integer"}, "gateway": {"type": "string"}}',
   'wifi', true);

-- CMDB CONFIGURATION ITEMS (SEED)
INSERT INTO configuration_items (id, tenant_id, class_id, name, display_name, status, environment, attributes) VALUES
  ('f0000000-0000-0000-0000-000000000001',
   'a0000000-0000-0000-0000-000000000001',
   'e0000000-0000-0000-0000-000000000001',
   'web-prod-01', 'Production Web Server 1', 'installed', 'production',
   '{"os": "Ubuntu 22.04", "cpu_cores": 8, "ram_gb": 32, "ip_address": "10.0.1.10"}'),
  ('f0000000-0000-0000-0000-000000000002',
   'a0000000-0000-0000-0000-000000000001',
   'e0000000-0000-0000-0000-000000000001',
   'web-prod-02', 'Production Web Server 2', 'installed', 'production',
   '{"os": "Ubuntu 22.04", "cpu_cores": 8, "ram_gb": 32, "ip_address": "10.0.1.11"}'),
  ('f0000000-0000-0000-0000-000000000003',
   'a0000000-0000-0000-0000-000000000001',
   'e0000000-0000-0000-0000-000000000003',
   'db-prod-01', 'Production PostgreSQL', 'installed', 'production',
   '{"engine": "PostgreSQL", "version": "16.2", "port": 5432, "max_connections": 200}'),
  ('f0000000-0000-0000-0000-000000000004',
   'a0000000-0000-0000-0000-000000000001',
   'e0000000-0000-0000-0000-000000000002',
   'nova-api', 'Nova Suite API', 'installed', 'production',
   '{"version": "1.0.0", "language": "TypeScript", "port": 4000, "url": "https://api.acme.local"}'),
  ('f0000000-0000-0000-0000-000000000005',
   'a0000000-0000-0000-0000-000000000001',
   'e0000000-0000-0000-0000-000000000004',
   'fw-prod-01', 'Production Firewall', 'installed', 'production',
   '{"device_type": "firewall", "ip_address": "10.0.0.1", "firmware_version": "7.4.1"}'),
  ('f7000000-0000-0000-0000-000000000001',
   'a0000000-0000-0000-0000-000000000001',
   'e0000000-0000-0000-0000-000000000028',
   'email-service', 'Email Service', 'installed', 'production',
   '{"tier": "gold"}'),
  ('f7000000-0000-0000-0000-000000000002',
   'a0000000-0000-0000-0000-000000000001',
   'e0000000-0000-0000-0000-000000000028',
   'vpn-service', 'VPN', 'installed', 'production',
   '{"tier": "gold"}'),
  ('f7000000-0000-0000-0000-000000000003',
   'a0000000-0000-0000-0000-000000000001',
   'e0000000-0000-0000-0000-000000000028',
   'sap-erp', 'SAP ERP', 'installed', 'production',
   '{"tier": "gold"}'),
  ('f7000000-0000-0000-0000-000000000004',
   'a0000000-0000-0000-0000-000000000001',
   'e0000000-0000-0000-0000-000000000028',
   'corporate-network', 'Corporate Network', 'installed', 'production',
   '{"tier": "gold"}'),
  ('f7000000-0000-0000-0000-000000000005',
   'a0000000-0000-0000-0000-000000000001',
   'e0000000-0000-0000-0000-000000000028',
   'file-storage', 'File Storage', 'installed', 'production',
   '{"tier": "silver"}');

-- CMDB RELATIONSHIPS (SEED)
INSERT INTO ci_relationships (tenant_id, source_ci_id, target_ci_id, relationship_type) VALUES
  -- Nova API runs on web servers
  ('a0000000-0000-0000-0000-000000000001',
   'f0000000-0000-0000-0000-000000000004', 'f0000000-0000-0000-0000-000000000001', 'runs_on'),
  ('a0000000-0000-0000-0000-000000000001',
   'f0000000-0000-0000-0000-000000000004', 'f0000000-0000-0000-0000-000000000002', 'runs_on'),
  -- Nova API depends on database
  ('a0000000-0000-0000-0000-000000000001',
   'f0000000-0000-0000-0000-000000000004', 'f0000000-0000-0000-0000-000000000003', 'depends_on'),
  -- Web servers connected to firewall
  ('a0000000-0000-0000-0000-000000000001',
   'f0000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000005', 'connected_to'),
  ('a0000000-0000-0000-0000-000000000001',
   'f0000000-0000-0000-0000-000000000002', 'f0000000-0000-0000-0000-000000000005', 'connected_to'),
  -- Business services depend on the infrastructure they need
  ('a0000000-0000-0000-0000-000000000001',
   'f7000000-0000-0000-0000-000000000003', 'f0000000-0000-0000-0000-000000000004', 'depends_on'),
  ('a0000000-0000-0000-0000-000000000001',
   'f7000000-0000-0000-0000-000000000003', 'f0000000-0000-0000-0000-000000000003', 'depends_on'),
  ('a0000000-0000-0000-0000-000000000001',
   'f7000000-0000-0000-0000-000000000004', 'f0000000-0000-0000-0000-000000000005', 'depends_on'),
  ('a0000000-0000-0000-0000-000000000001',
   'f7000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000001', 'depends_on'),
  ('a0000000-0000-0000-0000-000000000001',
   'f7000000-0000-0000-0000-000000000005', 'f0000000-0000-0000-0000-000000000003', 'depends_on');

-- ============================================================
-- DEFERRED FOREIGN KEYS
-- ============================================================
ALTER TABLE incidents
  ADD CONSTRAINT fk_incidents_ci
  FOREIGN KEY (configuration_item_id) REFERENCES configuration_items(id);

ALTER TABLE services
  ADD CONSTRAINT fk_services_cmdb_ci
  FOREIGN KEY (cmdb_ci_id) REFERENCES configuration_items(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX uq_services_tenant_cmdb_ci
  ON services(tenant_id, cmdb_ci_id)
  WHERE cmdb_ci_id IS NOT NULL;

CREATE INDEX idx_services_cmdb_ci
  ON services(tenant_id, cmdb_ci_id)
  WHERE cmdb_ci_id IS NOT NULL;

UPDATE services
   SET cmdb_ci_id = CASE id
     WHEN 'a6000000-0000-0000-0000-000000000001' THEN 'f7000000-0000-0000-0000-000000000001'::uuid
     WHEN 'a6000000-0000-0000-0000-000000000002' THEN 'f7000000-0000-0000-0000-000000000002'::uuid
     WHEN 'a6000000-0000-0000-0000-000000000003' THEN 'f7000000-0000-0000-0000-000000000003'::uuid
     WHEN 'a6000000-0000-0000-0000-000000000004' THEN 'f7000000-0000-0000-0000-000000000004'::uuid
     WHEN 'a6000000-0000-0000-0000-000000000005' THEN 'f7000000-0000-0000-0000-000000000005'::uuid
     ELSE cmdb_ci_id
   END
 WHERE tenant_id = 'a0000000-0000-0000-0000-000000000001';

-- ============================================================
-- IMPORT STAGING TABLES
-- ============================================================

CREATE TABLE import_jobs (
  id              uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  created_by      uuid NOT NULL REFERENCES users(id),
  entity_type     text NOT NULL,
  file_name       text NOT NULL,
  status          text NOT NULL DEFAULT 'uploaded'
                  CHECK (status IN ('uploaded', 'validated', 'committed', 'failed')),
  column_mapping  jsonb,
  total_rows      integer NOT NULL DEFAULT 0,
  valid_rows      integer NOT NULL DEFAULT 0,
  error_rows      integer NOT NULL DEFAULT 0,
  warning_rows    integer NOT NULL DEFAULT 0,
  committed_rows  integer NOT NULL DEFAULT 0,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE import_rows (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  job_id      uuid NOT NULL REFERENCES import_jobs(id) ON DELETE CASCADE,
  row_number  integer NOT NULL,
  raw_data    jsonb NOT NULL,
  mapped_data jsonb,
  status      text NOT NULL DEFAULT 'pending'
              CHECK (status IN ('pending', 'valid', 'warning', 'error', 'committed')),
  errors      jsonb DEFAULT '[]',
  warnings    jsonb DEFAULT '[]',
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_import_jobs_column_mapping_gin ON import_jobs USING gin (column_mapping);
CREATE INDEX idx_import_rows_job ON import_rows(job_id);
CREATE INDEX idx_import_rows_status ON import_rows(job_id, status);
CREATE INDEX idx_import_rows_raw_data_gin ON import_rows USING gin (raw_data);
CREATE INDEX idx_import_rows_mapped_data_gin ON import_rows USING gin (mapped_data);
CREATE INDEX idx_import_rows_errors_gin ON import_rows USING gin (errors);
CREATE INDEX idx_import_rows_warnings_gin ON import_rows USING gin (warnings);

-- ============================================================
-- CATALOG WORKFLOW TASKS
-- ============================================================

CREATE TABLE catalog_tasks (
  id                uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id         uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  external_key       text,
  service_item_id   uuid NOT NULL REFERENCES service_items(id) ON DELETE CASCADE,
  name              text NOT NULL,
  description       text,
  instructions      text,
  task_type         text NOT NULL DEFAULT 'manual'
                    CHECK (task_type IN ('approval', 'manual', 'automated')),
  task_order        integer NOT NULL DEFAULT 1,
  assigned_group_id uuid REFERENCES assignment_groups(id),
  sla_hours         integer,
  automation_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_active         boolean NOT NULL DEFAULT true,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_catalog_tasks_item ON catalog_tasks(service_item_id, task_order);
CREATE UNIQUE INDEX uq_catalog_tasks_tenant_external_key ON catalog_tasks(tenant_id, external_key);

CREATE SEQUENCE task_number_seq START 1000;

CREATE TABLE request_tasks (
  id                uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id         uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  number            text NOT NULL,
  request_id        uuid NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  catalog_task_id   uuid REFERENCES catalog_tasks(id),
  task_order        integer NOT NULL,
  name              text NOT NULL,
  description       text,
  instructions      text,
  task_type         text NOT NULL
                    CHECK (task_type IN ('approval', 'manual', 'automated')),
  is_active         boolean NOT NULL DEFAULT true,
  status            text NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'in_progress', 'completed', 'skipped', 'rejected', 'failed', 'cancelled')),
  assigned_to       uuid REFERENCES users(id),
  assigned_group_id uuid REFERENCES assignment_groups(id),
  started_at        timestamptz,
  completed_at      timestamptz,
  completed_by      uuid REFERENCES users(id),
  outcome           text CHECK (outcome IN ('approved', 'rejected')),
  notes             text,
  automation_checkpoint jsonb,
  parent_task_id    uuid REFERENCES request_tasks(id) ON DELETE CASCADE,
  sla_hours         integer,
  sla_definition_id uuid,
  sla_due_at        timestamptz,
  sla_breached      boolean NOT NULL DEFAULT false,
  created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_request_tasks_request ON request_tasks(request_id, task_order);
CREATE INDEX idx_request_tasks_sla ON request_tasks(tenant_id, sla_breached, sla_due_at) WHERE sla_due_at IS NOT NULL;

-- Demo catalog workflow tasks (request fulfillment)
INSERT INTO catalog_tasks (
  id, tenant_id, service_item_id, name, description, instructions, task_type, task_order, assigned_group_id, sla_hours, automation_config, is_active
) VALUES
  ('d1000000-0000-0000-0000-000000000601',
   'a0000000-0000-0000-0000-000000000001',
   'd0000000-0000-0000-0000-000000000001',
   'Provision Laptop (Automated)',
   'Demo workflow: create and assign the laptop CI internally.',
   'Creates a laptop CI and assigns it to requested_for/requester.',
   'automated',
   1,
   'a5000000-0000-0000-0000-000000000001',
   8,
   '{
      "kind":"state_machine",
      "schemaVersion":1,
      "startAt":"create_ci",
      "states":[
        {
          "id":"create_ci",
          "type":"activity",
          "method":"POST",
          "url":"http://nova-engine:4000/api/catalog/automation/create-laptop-ci",
          "headers":{
            "X-Automation-Key":"{{env.CATALOG_AUTOMATION_SHARED_KEY}}",
            "Content-Type":"application/json"
          },
          "body":"{\"request_id\":\"{{request.id}}\",\"asset_tag\":\"LAP-{{request.number}}\",\"vendor_order_id\":\"{{request.id}}\"}",
          "timeoutSeconds":30,
          "retryAttempts":2,
          "retryBackoffSec":2,
          "onError":"fail",
          "onSuccess":{
            "mergeFormData":{
              "laptop_ci_result":"{{response.body}}"
            }
          },
          "transitions":[{"to":"done","when":"success"},{"to":"failed","when":"failure"}]
        },
        {"id":"done","type":"end","result":"success"},
        {"id":"failed","type":"end","result":"failure","onFailure":{"rejectRequest":true}}
      ]
    }'::jsonb,
   true),
  ('d1000000-0000-0000-0000-000000000602',
   'a0000000-0000-0000-0000-000000000001',
   'd0000000-0000-0000-0000-000000000001',
   'IT Fulfillment Confirmation',
   'Confirm the created CI is assigned to the target user.',
   'Verify CI was created and assigned to the target user before closing the request.',
   'manual',
   2,
   'a5000000-0000-0000-0000-000000000001',
   8,
   '{}'::jsonb,
   true),
  ('d1000000-0000-0000-0000-000000000501',
   'a0000000-0000-0000-0000-000000000001',
   'd0000000-0000-0000-0000-000000000005',
   'Support Group Manager Approval',
   'Approval from the selected support group manager is required.',
   'Approval mode is group_manager. This gate is auto-assigned to the selected group manager.',
   'approval',
   1,
   'a5000000-0000-0000-0000-000000000001',
   8,
   '{"approval_mode":"group_manager"}',
   true),
  ('d1000000-0000-0000-0000-000000000502',
   'a0000000-0000-0000-0000-000000000001',
   'd0000000-0000-0000-0000-000000000005',
   'Add Membership (Automated)',
   'Demo Temporal automation: add selected user to selected support group.',
  'Requires env CATALOG_AUTOMATION_SHARED_KEY on API/worker. Uses X-Automation-Key for internal automation auth.',
   'automated',
   2,
   'a5000000-0000-0000-0000-000000000001',
   4,
   '{
      "kind":"state_machine",
      "schemaVersion":1,
      "startAt":"add_member",
      "states":[
        {
          "id":"add_member",
          "type":"activity",
          "method":"POST",
          "url":"http://nova-engine:4000/api/catalog/automation/add-support-group-member",
          "headers":{
            "X-Automation-Key":"{{env.CATALOG_AUTOMATION_SHARED_KEY}}",
            "Content-Type":"application/json"
          },
          "body":"{\"request_id\":\"{{request.id}}\",\"user_id\":\"{{request.form_data.target_user_id}}\",\"group_name\":\"{{request.form_data.target_group_name}}\"}",
          "timeoutSeconds":30,
          "retryAttempts":2,
          "retryBackoffSec":2,
          "onError":"fail",
          "onSuccess":{
            "mergeFormData":{
              "membership_result":"{{response.body}}"
            }
          },
          "transitions":[{"to":"done","when":"success"},{"to":"failed","when":"failure"}]
        },
        {"id":"done","type":"end","result":"success"},
        {"id":"failed","type":"end","result":"failure","onFailure":{"rejectRequest":true}}
      ]
    }'::jsonb,
   true),
  ('d1000000-0000-0000-0000-000000000503',
   'a0000000-0000-0000-0000-000000000001',
   'd0000000-0000-0000-0000-000000000005',
   'Fulfillment Verification',
   'Manual check and requester communication.',
   'Confirm the user appears in assignment group members and notify requester.',
   'manual',
   3,
   'a5000000-0000-0000-0000-000000000001',
   8,
   '{}'::jsonb,
   true),
  ('d1000000-0000-0000-0000-000000000201',
   'a0000000-0000-0000-0000-000000000001',
   'd0000000-0000-0000-0000-000000000002',
   'Install requested software',
   'Package and install the approved application on the requester device.',
   'Confirm the software name and version, then install and record the result.',
   'manual',
   1,
   'a5000000-0000-0000-0000-000000000003',
   24,
   '{}'::jsonb,
   true),
  ('d1000000-0000-0000-0000-000000000301',
   'a0000000-0000-0000-0000-000000000001',
   'd0000000-0000-0000-0000-000000000003',
   'Manager Approval',
   'The hiring manager confirms the new starter and requested systems.',
   'Approve only if the employee name, department, and start date are correct.',
   'approval',
   1,
   NULL,
   8,
   '{"approval_mode":"requester_manager"}'::jsonb,
   true),
  ('d1000000-0000-0000-0000-000000000302',
   'a0000000-0000-0000-0000-000000000001',
   'd0000000-0000-0000-0000-000000000003',
   'Create accounts',
   'Provision mailbox, collaboration, and access for the new starter.',
   'Create the requested systems and send credentials through the approved channel.',
   'manual',
   2,
   'a5000000-0000-0000-0000-000000000001',
   48,
   '{}'::jsonb,
   true),
  ('d1000000-0000-0000-0000-000000000401',
   'a0000000-0000-0000-0000-000000000001',
   'd0000000-0000-0000-0000-000000000004',
   'Triage and resolve',
   'Service Desk handles the general IT request.',
   'Contact the requester, resolve or escalate, and record the outcome.',
   'manual',
   1,
   'a5000000-0000-0000-0000-000000000001',
   8,
   '{}'::jsonb,
   true);

-- ============================================================
-- ATTACHMENTS
-- ============================================================

CREATE TABLE attachments (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  entity_type   text NOT NULL,
  entity_id     uuid NOT NULL,
  file_name     text NOT NULL,
  mime_type     text NOT NULL,
  size_bytes    integer NOT NULL,
  storage_key   text NOT NULL,
  uploaded_by   uuid NOT NULL REFERENCES users(id),
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_attachments_entity ON attachments(entity_type, entity_id);

-- ============================================================
-- SLA DEFINITIONS
-- ============================================================

CREATE TABLE sla_definitions (
  id              uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name            text NOT NULL,
  description     text,
  process_type    text NOT NULL DEFAULT 'incident'
                  CHECK (process_type IN ('incident', 'request', 'task', 'problem', 'change')),
  -- Trigger conditions (when does this SLA apply?)
  condition_priority   integer CHECK (condition_priority BETWEEN 1 AND 5),
  condition_impact     text CHECK (condition_impact IN ('low', 'medium', 'high')),
  condition_urgency    text CHECK (condition_urgency IN ('low', 'medium', 'high')),
  condition_category   text,
  condition_category_id uuid REFERENCES incident_categories(id) ON DELETE SET NULL,
  condition_service_id uuid REFERENCES services(id) ON DELETE SET NULL,
  -- SLA timing
  resolution_hours     integer NOT NULL DEFAULT 24,
  response_hours       integer,
  auto_close_days      integer NOT NULL DEFAULT 7 CHECK (auto_close_days BETWEEN 1 AND 365),
  warning_pct          integer NOT NULL DEFAULT 80
                       CHECK (warning_pct BETWEEN 1 AND 99),
  -- Breach actions
  on_warning           jsonb NOT NULL DEFAULT '[]',
  on_breach            jsonb NOT NULL DEFAULT '[]',
  -- Metadata
  is_active            boolean NOT NULL DEFAULT true,
  sort_order           integer NOT NULL DEFAULT 100,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_sla_definitions_tenant ON sla_definitions(tenant_id, process_type, is_active);
CREATE INDEX idx_sla_definitions_on_warning_gin ON sla_definitions USING gin (on_warning);
CREATE INDEX idx_sla_definitions_on_breach_gin ON sla_definitions USING gin (on_breach);

ALTER TABLE incidents
  ADD COLUMN sla_definition_id uuid REFERENCES sla_definitions(id) ON DELETE SET NULL;

CREATE INDEX idx_incidents_sla_definition ON incidents(sla_definition_id);

ALTER TABLE requests
  ADD CONSTRAINT requests_sla_definition_id_fkey
  FOREIGN KEY (sla_definition_id) REFERENCES sla_definitions(id) ON DELETE SET NULL;

ALTER TABLE request_tasks
  ADD CONSTRAINT request_tasks_sla_definition_id_fkey
  FOREIGN KEY (sla_definition_id) REFERENCES sla_definitions(id) ON DELETE SET NULL;

CREATE TRIGGER trg_sla_definitions_updated_at
  BEFORE UPDATE ON sla_definitions
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- Durable once-send ledger for SLA warning / breach notifications
CREATE TABLE sla_notifications_sent (
  id           uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  entity_type  text NOT NULL
               CHECK (entity_type IN ('incident', 'request', 'task', 'problem', 'change')),
  entity_id    uuid NOT NULL,
  target       text NOT NULL CHECK (target IN ('response', 'resolution')),
  "trigger"    text NOT NULL CHECK ("trigger" IN ('warning', 'breach')),
  sent_at      timestamptz NOT NULL DEFAULT now(),
  created_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sla_notifications_sent_once_unique
    UNIQUE (tenant_id, entity_type, entity_id, target, "trigger")
);

CREATE INDEX idx_sla_notifications_sent_entity
  ON sla_notifications_sent(tenant_id, entity_type, entity_id, sent_at DESC);

-- ============================================================
-- BUSINESS CALENDARS (SLA business-hours clock)
-- ============================================================

CREATE TABLE business_calendars (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name        text NOT NULL,
  timezone    text NOT NULL DEFAULT 'UTC',
  is_default  boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_business_calendars_tenant ON business_calendars(tenant_id);

CREATE UNIQUE INDEX uq_business_calendars_tenant_default
  ON business_calendars(tenant_id)
  WHERE is_default = true;

CREATE TRIGGER trg_business_calendars_updated_at
  BEFORE UPDATE ON business_calendars
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TABLE business_hours (
  id           uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  calendar_id  uuid NOT NULL REFERENCES business_calendars(id) ON DELETE CASCADE,
  day_of_week  integer NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
  start_time   time NOT NULL,
  end_time     time NOT NULL,
  CHECK (end_time > start_time)
);

CREATE INDEX idx_business_hours_calendar ON business_hours(calendar_id, day_of_week);

CREATE TABLE holidays (
  id               uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  calendar_id      uuid NOT NULL REFERENCES business_calendars(id) ON DELETE CASCADE,
  holiday_date     date NOT NULL,
  name             text NOT NULL,
  recurs_annually  boolean NOT NULL DEFAULT false
);

CREATE INDEX idx_holidays_calendar ON holidays(calendar_id, holiday_date);

CREATE UNIQUE INDEX uq_holidays_calendar_date
  ON holidays(calendar_id, holiday_date)
  WHERE recurs_annually = false;

CREATE UNIQUE INDEX uq_holidays_calendar_recurring
  ON holidays(calendar_id, (EXTRACT(MONTH FROM holiday_date)), (EXTRACT(DAY FROM holiday_date)))
  WHERE recurs_annually = true;

-- Seed SLA definitions
INSERT INTO sla_definitions (tenant_id, name, description, process_type, condition_priority, resolution_hours, response_hours, auto_close_days, warning_pct, on_warning, on_breach, sort_order) VALUES
  ('a0000000-0000-0000-0000-000000000001',
   'P1 Critical', 'Critical priority incidents require fastest resolution',
   'incident', 1, 4, 1, 7, 80,
   '["notify_assignee", "notify_group_manager", "auto_assign"]',
   '["escalate_priority", "notify_assignee", "notify_group_manager", "reassign"]',
   10),
  ('a0000000-0000-0000-0000-000000000001',
   'P2 High', 'High priority incidents',
   'incident', 2, 8, 2, 7, 80,
   '["notify_assignee", "auto_assign"]',
   '["escalate_priority", "notify_assignee", "notify_group_manager"]',
   20),
  ('a0000000-0000-0000-0000-000000000001',
   'P3 Medium', 'Standard priority incidents',
   'incident', 3, 24, 4, 7, 80,
   '["notify_assignee"]',
   '["escalate_priority", "notify_assignee"]',
   30),
  ('a0000000-0000-0000-0000-000000000001',
   'P4 Low', 'Low priority incidents',
   'incident', 4, 48, 8, 7, 80,
   '["notify_assignee"]',
   '["notify_assignee", "notify_group_manager"]',
   40),
  ('a0000000-0000-0000-0000-000000000001',
   'P5 Planning', 'Lowest priority – planned work',
   'incident', 5, 72, 24, 7, 80,
   '["notify_assignee"]',
   '["notify_assignee"]',
   50),
  ('a0000000-0000-0000-0000-000000000001',
   'Standard request', 'Default catalog request SLA',
   'request', NULL, 72, 8, 7, 80,
   '["notify_assignee"]',
   '["notify_assignee"]',
   60),
  ('a0000000-0000-0000-0000-000000000001',
   'Standard request task', 'Default fulfillment task SLA',
   'task', NULL, 24, 4, 7, 80,
   '["notify_assignee"]',
   '["notify_assignee"]',
   65);

-- ============================================================
-- TENANT CREDENTIALS
-- ============================================================

CREATE TABLE tenant_credentials (
  id              uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  slug            text NOT NULL,
  label           text NOT NULL,
  description     text,
  secret_enc      bytea NOT NULL,
  key_version     integer NOT NULL DEFAULT 1,
  created_by      uuid REFERENCES users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, slug),
  CONSTRAINT tenant_credentials_slug_format CHECK (
    char_length(slug) <= 64 AND slug ~ '^[a-z][a-z0-9_]*$'
  )
);

CREATE INDEX idx_tenant_credentials_tenant ON tenant_credentials(tenant_id);

CREATE TRIGGER trg_tenant_credentials_updated_at
  BEFORE UPDATE ON tenant_credentials
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ============================================================
-- DATA SOURCES
-- ============================================================

CREATE TABLE data_sources (
  id              uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  external_key    text,
  name            text NOT NULL,
  description     text,
  entity_type     text NOT NULL,
  source_type     text NOT NULL DEFAULT 'csv_url'
                  CHECK (source_type IN ('csv_url', 'json_url', 'rest_api', 'sftp', 'intune', 'jamf')),
  source_config   jsonb NOT NULL DEFAULT '{}',
  column_mapping  jsonb NOT NULL DEFAULT '{}',
  schedule_cron   text NOT NULL DEFAULT '0 2 * * *',
  schedule_enabled boolean NOT NULL DEFAULT false,
  import_mode     text NOT NULL DEFAULT 'insert'
                  CHECK (import_mode IN ('insert', 'upsert', 'full_sync')),
  upsert_key      text,
  last_run_at     timestamptz,
  last_run_status text,
  created_by      uuid REFERENCES users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX uq_data_sources_tenant_external_key ON data_sources(tenant_id, external_key);
CREATE INDEX idx_data_sources_tenant ON data_sources(tenant_id);
CREATE INDEX idx_data_sources_source_config_gin ON data_sources USING gin (source_config);
CREATE INDEX idx_data_sources_column_mapping_gin ON data_sources USING gin (column_mapping);

CREATE TRIGGER trg_data_sources_updated_at
  BEFORE UPDATE ON data_sources
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TABLE data_source_runs (
  id              uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  data_source_id  uuid NOT NULL REFERENCES data_sources(id) ON DELETE CASCADE,
  tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  status          text NOT NULL DEFAULT 'running'
                  CHECK (status IN ('running', 'completed', 'failed')),
  trigger_type    text NOT NULL DEFAULT 'manual'
                  CHECK (trigger_type IN ('manual', 'scheduled')),
  total_rows      integer NOT NULL DEFAULT 0,
  committed_rows  integer NOT NULL DEFAULT 0,
  error_rows      integer NOT NULL DEFAULT 0,
  skipped_rows    integer NOT NULL DEFAULT 0,
  error_message   text,
  error_samples   jsonb NOT NULL DEFAULT '[]',
  run_meta        jsonb NOT NULL DEFAULT '{}',
  execution_key   text,
  attempt         integer NOT NULL DEFAULT 1,
  next_row        integer NOT NULL DEFAULT 0,
  started_at      timestamptz NOT NULL DEFAULT now(),
  completed_at    timestamptz,
  CONSTRAINT data_source_runs_execution_key_key UNIQUE (data_source_id, execution_key)
);

CREATE INDEX idx_data_source_runs_ds ON data_source_runs(data_source_id);
CREATE INDEX idx_data_source_runs_error_samples_gin ON data_source_runs USING gin (error_samples);
CREATE INDEX idx_data_source_runs_run_meta_gin ON data_source_runs USING gin (run_meta);

-- ============================================================
-- REPORTING EXPORTS
-- ============================================================

CREATE TABLE report_exports (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  created_by    uuid REFERENCES users(id) ON DELETE SET NULL,
  report_key    text NOT NULL,
  status        text NOT NULL DEFAULT 'completed',
  row_count     integer NOT NULL DEFAULT 0,
  generated_at  timestamptz NOT NULL DEFAULT now(),
  payload       jsonb NOT NULL DEFAULT '{}'::jsonb,
  format        text NOT NULL DEFAULT 'json'
                CHECK (format IN ('json', 'csv', 'pdf')),
  filename      text
);
CREATE INDEX idx_report_exports_tenant ON report_exports(tenant_id, generated_at DESC);

CREATE TABLE report_definitions (
  id               uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id        uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name             text NOT NULL,
  description      text,
  is_shared        boolean NOT NULL DEFAULT false,
  allowed_roles    text[] NOT NULL DEFAULT ARRAY[]::text[],
  layout           jsonb NOT NULL DEFAULT '{}'::jsonb,
  components       jsonb NOT NULL DEFAULT '[]'::jsonb,
  default_filters  jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by       uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by       uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  last_run_at      timestamptz,
  version          integer NOT NULL DEFAULT 1,
  schedule_enabled boolean NOT NULL DEFAULT false,
  schedule_cron    text NOT NULL DEFAULT '0 6 * * *',
  schedule_format  text NOT NULL DEFAULT 'csv'
                   CHECK (schedule_format IN ('csv', 'pdf')),
  schedule_email   text,
  CONSTRAINT report_definitions_name_len CHECK (length(trim(name)) > 0)
);
CREATE INDEX idx_report_definitions_tenant ON report_definitions(tenant_id, updated_at DESC);
CREATE INDEX idx_report_definitions_components_gin ON report_definitions USING gin (components);
CREATE INDEX idx_report_definitions_allowed_roles_gin ON report_definitions USING gin (allowed_roles);

CREATE TRIGGER trg_report_definitions_updated_at
  BEFORE UPDATE ON report_definitions
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TABLE report_activity_events (
  id                   uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id            uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  report_definition_id uuid REFERENCES report_definitions(id) ON DELETE CASCADE,
  actor_user_id        uuid REFERENCES users(id) ON DELETE SET NULL,
  action               text NOT NULL,
  metadata             jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_report_activity_events_tenant ON report_activity_events(tenant_id, created_at DESC);
CREATE INDEX idx_report_activity_events_report ON report_activity_events(report_definition_id, created_at DESC);

-- ============================================================
-- TENANT SETTINGS
-- ============================================================

CREATE TABLE tenant_settings (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  key         text NOT NULL,
  value       text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, key)
);

CREATE INDEX idx_tenant_settings_tenant ON tenant_settings(tenant_id);

CREATE TRIGGER trg_tenant_settings_updated_at
  BEFORE UPDATE ON tenant_settings
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- Seed default theme
INSERT INTO tenant_settings (tenant_id, key, value) VALUES
  ('a0000000-0000-0000-0000-000000000001', 'app_name', 'Nova Suite'),
  ('a0000000-0000-0000-0000-000000000001', 'app_subtitle', 'Service Management'),
  ('a0000000-0000-0000-0000-000000000001', 'primary_color', '#4f46e5'),
  ('a0000000-0000-0000-0000-000000000001', 'sidebar_bg', '#0f172a'),
  ('a0000000-0000-0000-0000-000000000001', 'sidebar_active_bg', '#4f46e5'),
  ('a0000000-0000-0000-0000-000000000001', 'login_bg_from', '#0f172a'),
  ('a0000000-0000-0000-0000-000000000001', 'login_bg_to', '#1e1b4b'),
  ('a0000000-0000-0000-0000-000000000001', 'dark_content_bg', '#0b1220'),
  ('a0000000-0000-0000-0000-000000000001', 'dark_surface_bg', '#1e293b'),
  ('a0000000-0000-0000-0000-000000000001', 'dark_muted_bg', '#111827'),
  ('a0000000-0000-0000-0000-000000000001', 'dark_border_color', '#475569'),
  ('a0000000-0000-0000-0000-000000000001', 'dark_text_primary', '#f1f5f9'),
  ('a0000000-0000-0000-0000-000000000001', 'dark_text_muted', '#94a3b8'),
  ('a0000000-0000-0000-0000-000000000001', 'catalog_currency', 'CHF'),
  ('a0000000-0000-0000-0000-000000000001', 'logo_url', ''),
  ('a0000000-0000-0000-0000-000000000001', 'ai_triage_on_create', 'true'),
  ('a0000000-0000-0000-0000-000000000001', 'ai_auto_apply_priority', 'false'),
  ('a0000000-0000-0000-0000-000000000001', 'ess_auto_deflect', 'false'),
  ('a0000000-0000-0000-0000-000000000001', 'ess_deflect_confidence_threshold', '0.65');

-- ============================================================
-- KNOWLEDGE BASE
-- ============================================================

CREATE TYPE kb_status AS ENUM ('draft', 'review', 'published', 'retired', 'outdated');

CREATE TABLE knowledge_bases (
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
CREATE INDEX idx_knowledge_bases_tenant ON knowledge_bases(tenant_id, is_active);
CREATE TYPE problem_status_enum AS ENUM (
  'new',
  'investigating',
  'root_cause_identified',
  'fix_in_progress',
  'resolved',
  'closed',
  'known_error',
  'cancelled'
);

CREATE TABLE knowledge_categories (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  knowledge_base_id uuid REFERENCES knowledge_bases(id) ON DELETE CASCADE,
  name          text NOT NULL,
  description   text,
  parent_id     uuid REFERENCES knowledge_categories(id) ON DELETE SET NULL,
  is_active     boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE SEQUENCE kb_number_seq START 1000;

CREATE TABLE knowledge_articles (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  number        text NOT NULL,
  title         text NOT NULL,
  content       text NOT NULL,
  category_id   uuid REFERENCES knowledge_categories(id) ON DELETE SET NULL,
  assignment_group_id uuid REFERENCES assignment_groups(id) ON DELETE SET NULL,
  knowledge_base_id uuid REFERENCES knowledge_bases(id) ON DELETE RESTRICT,
  owner_group_id uuid REFERENCES assignment_groups(id) ON DELETE SET NULL,
  valid_to      date,
  template_key  text,
  is_featured   boolean NOT NULL DEFAULT false,
  root_article_id uuid REFERENCES knowledge_articles(id) ON DELETE SET NULL,
  previous_version_id uuid REFERENCES knowledge_articles(id) ON DELETE SET NULL,
  version_no    integer NOT NULL DEFAULT 1,
  is_active     boolean NOT NULL DEFAULT true,
  status        kb_status NOT NULL DEFAULT 'draft',
  author_id     uuid REFERENCES users(id) ON DELETE SET NULL,
  view_count    integer NOT NULL DEFAULT 0,
  meta_data     jsonb NOT NULL DEFAULT '{}'::jsonb,
  search_vector tsvector GENERATED ALWAYS AS (
    to_tsvector('simple', COALESCE(title, '') || ' ' || COALESCE(content, ''))
  ) STORED,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT knowledge_articles_tenant_number_key UNIQUE (tenant_id, number)
);

CREATE INDEX idx_kb_articles_tenant_status ON knowledge_articles(tenant_id, status, updated_at DESC);
CREATE INDEX idx_kb_articles_category ON knowledge_articles(tenant_id, category_id);
CREATE INDEX idx_kb_articles_assignment_group ON knowledge_articles(tenant_id, assignment_group_id);
CREATE INDEX idx_kb_articles_meta_data_gin ON knowledge_articles USING gin (meta_data);
CREATE INDEX idx_kb_articles_number_trgm ON knowledge_articles USING gin (number gin_trgm_ops);
CREATE INDEX idx_kb_articles_title_trgm ON knowledge_articles USING gin (title gin_trgm_ops);
CREATE INDEX idx_kb_articles_content_trgm ON knowledge_articles USING gin (content gin_trgm_ops);
CREATE INDEX idx_kb_articles_search_vector ON knowledge_articles USING gin (search_vector);
CREATE UNIQUE INDEX uq_knowledge_categories_base_parent_name
  ON knowledge_categories(tenant_id, knowledge_base_id, parent_id, name)
  WHERE parent_id IS NOT NULL;
CREATE UNIQUE INDEX uq_knowledge_categories_base_root_name
  ON knowledge_categories(tenant_id, knowledge_base_id, name)
  WHERE parent_id IS NULL;
CREATE INDEX idx_kb_articles_base ON knowledge_articles(tenant_id, knowledge_base_id, status);
CREATE INDEX idx_kb_articles_valid_to ON knowledge_articles(tenant_id, valid_to) WHERE valid_to IS NOT NULL;

CREATE TABLE knowledge_category_translations (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  category_id uuid NOT NULL REFERENCES knowledge_categories(id) ON DELETE CASCADE,
  locale      text NOT NULL,
  name        text,
  description text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT knowledge_category_translations_locale_check
    CHECK (locale IN ('de', 'de-ch', 'fr', 'it')),
  UNIQUE (tenant_id, category_id, locale)
);
CREATE INDEX idx_knowledge_category_translations_lookup
  ON knowledge_category_translations(tenant_id, category_id, locale);
CREATE INDEX idx_knowledge_category_translations_name_trgm
  ON knowledge_category_translations USING gin (name gin_trgm_ops);

CREATE TABLE knowledge_article_translations (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  article_id  uuid NOT NULL REFERENCES knowledge_articles(id) ON DELETE CASCADE,
  locale      text NOT NULL,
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
CREATE INDEX idx_knowledge_article_translations_lookup
  ON knowledge_article_translations(tenant_id, article_id, locale);
CREATE INDEX idx_knowledge_article_translations_title_trgm
  ON knowledge_article_translations USING gin (title gin_trgm_ops);
CREATE INDEX idx_knowledge_article_translations_search_vector
  ON knowledge_article_translations USING gin (search_vector);

CREATE TABLE incident_kb_resolutions (
  incident_id   uuid REFERENCES incidents(id) ON DELETE CASCADE,
  kb_id         uuid REFERENCES knowledge_articles(id) ON DELETE CASCADE,
  resolved_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  applied_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (incident_id, kb_id)
);

CREATE TABLE kb_approval_workflows (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  knowledge_base_id uuid REFERENCES knowledge_bases(id) ON DELETE SET NULL,
  name          text NOT NULL,
  category_id   uuid REFERENCES knowledge_categories(id) ON DELETE SET NULL,
  steps         jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_active     boolean NOT NULL DEFAULT true,
  sort_order    integer NOT NULL DEFAULT 100,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_kb_workflows_tenant ON kb_approval_workflows(tenant_id, is_active, sort_order);

CREATE TABLE kb_article_approvals (
  id                  uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  article_id          uuid NOT NULL REFERENCES knowledge_articles(id) ON DELETE CASCADE,
  tenant_id           uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  step_order          integer NOT NULL,
  assignment_group_id uuid NOT NULL REFERENCES assignment_groups(id) ON DELETE RESTRICT,
  status              text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  decided_by          uuid REFERENCES users(id) ON DELETE SET NULL,
  decided_at          timestamptz,
  notes               text,
  UNIQUE(article_id, step_order)
);
CREATE INDEX idx_kb_article_approvals_article ON kb_article_approvals(article_id, step_order);

CREATE TABLE kb_article_ratings (
  id         uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  article_id uuid NOT NULL REFERENCES knowledge_articles(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  rating     smallint NOT NULL CHECK (rating IN (-1, 1)),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(article_id, user_id)
);
CREATE INDEX idx_kb_article_ratings_article ON kb_article_ratings(article_id);

CREATE TABLE kb_article_feedback (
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
CREATE INDEX idx_kb_article_feedback_article ON kb_article_feedback(tenant_id, article_id, created_at DESC);

CREATE TABLE knowledge_search_events (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id       uuid REFERENCES users(id) ON DELETE SET NULL,
  query         text NOT NULL,
  result_count  integer NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE knowledge_gaps (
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
CREATE INDEX idx_knowledge_gaps_tenant_status ON knowledge_gaps(tenant_id, status, updated_at DESC);
CREATE UNIQUE INDEX uq_knowledge_gaps_open_search
  ON knowledge_gaps(tenant_id, lower(query))
  WHERE source = 'search' AND status <> 'closed' AND query IS NOT NULL;

CREATE TABLE service_runbook_links (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  service_id    uuid NOT NULL REFERENCES services(id) ON DELETE CASCADE,
  kb_article_id uuid NOT NULL REFERENCES knowledge_articles(id) ON DELETE CASCADE,
  sort_order    integer NOT NULL DEFAULT 100,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, service_id, kb_article_id)
);

CREATE INDEX idx_service_runbook_links_service ON service_runbook_links(tenant_id, service_id, sort_order);

CREATE SEQUENCE IF NOT EXISTS problem_number_seq START 1;

CREATE TABLE problems (
  id                  uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id           uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  number              text NOT NULL,
  title               text NOT NULL,
  description         text,
  priority            text NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'critical')),
  impact              text NOT NULL DEFAULT 'medium' CHECK (impact IN ('low', 'medium', 'high')),
  urgency             text NOT NULL DEFAULT 'medium' CHECK (urgency IN ('low', 'medium', 'high')),
  category            text,
  is_active           boolean NOT NULL DEFAULT true,
  status              problem_status_enum NOT NULL DEFAULT 'new',
  root_cause          text,
  symptoms            text,
  workaround          text,
  permanent_fix       text,
  reported_by         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  assigned_to         uuid REFERENCES users(id) ON DELETE SET NULL,
  assignment_group_id uuid REFERENCES assignment_groups(id) ON DELETE SET NULL,
  affected_ci         uuid REFERENCES configuration_items(id) ON DELETE SET NULL,
  resolution_notes    text,
  resolution_code     text CHECK (resolution_code IS NULL OR resolution_code IN ('fix_applied', 'risk_accepted', 'duplicate', 'canceled')),
  duplicate_of_id     uuid REFERENCES problems(id) ON DELETE SET NULL,
  risk_accepted_reason text,
  confirmed_at        timestamptz,
  confirmed_by        uuid REFERENCES users(id) ON DELETE SET NULL,
  sla_due_at          timestamptz,
  sla_breached        boolean NOT NULL DEFAULT false,
  resolved_at         timestamptz,
  resolved_by         uuid REFERENCES users(id) ON DELETE SET NULL,
  closed_at           timestamptz,
  closed_by           uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, number)
);
CREATE INDEX idx_problems_tenant_status ON problems(tenant_id, status, updated_at DESC);
CREATE INDEX idx_problems_assignment_group ON problems(tenant_id, assignment_group_id);
CREATE INDEX idx_problems_assigned_to ON problems(tenant_id, assigned_to);
CREATE INDEX idx_problems_reported_by ON problems(tenant_id, reported_by);
CREATE INDEX idx_problems_affected_ci ON problems(tenant_id, affected_ci);
CREATE INDEX idx_problems_search_title ON problems USING gin (title gin_trgm_ops);
CREATE INDEX idx_problems_search_desc ON problems USING gin (description gin_trgm_ops);
CREATE INDEX idx_problems_search_number ON problems USING gin (number gin_trgm_ops);
CREATE INDEX idx_problems_sla_due_at ON problems(tenant_id, sla_due_at) WHERE sla_due_at IS NOT NULL;
CREATE INDEX idx_problems_duplicate_of ON problems(tenant_id, duplicate_of_id) WHERE duplicate_of_id IS NOT NULL;

CREATE TABLE problem_journal (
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
CREATE INDEX idx_problem_journal_problem ON problem_journal(tenant_id, problem_id, created_at DESC);

CREATE TABLE problem_incidents (
  id                uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id         uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  problem_id        uuid NOT NULL REFERENCES problems(id) ON DELETE CASCADE,
  incident_id       uuid NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  relationship_type text NOT NULL DEFAULT 'caused_by'
                    CHECK (relationship_type IN ('caused_by', 'related_to', 'symptom_of')),
  created_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, problem_id, incident_id)
);
CREATE INDEX idx_problem_incidents_problem ON problem_incidents(tenant_id, problem_id);
CREATE INDEX idx_problem_incidents_incident ON problem_incidents(tenant_id, incident_id);

CREATE TABLE known_errors (
  id                uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id         uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  problem_id        uuid NOT NULL REFERENCES problems(id) ON DELETE CASCADE,
  title             text NOT NULL,
  symptoms          text NOT NULL,
  workaround        text NOT NULL,
  root_cause        text,
  permanent_fix_eta date,
  tags              text[] NOT NULL DEFAULT '{}',
  severity          text CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  is_active         boolean NOT NULL DEFAULT true,
  kb_article_id     uuid REFERENCES knowledge_articles(id) ON DELETE SET NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_known_errors_problem ON known_errors(tenant_id, problem_id, is_active);
CREATE INDEX idx_known_errors_kb_article ON known_errors(tenant_id, kb_article_id);
CREATE INDEX idx_known_errors_tags_gin ON known_errors USING gin (tags);

CREATE TABLE problem_tasks (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  problem_id    uuid NOT NULL REFERENCES problems(id) ON DELETE CASCADE,
  title         text NOT NULL,
  description   text,
  task_type     text CHECK (task_type IN ('investigate', 'analyze', 'test', 'document', 'rca', 'general')),
  is_active     boolean NOT NULL DEFAULT true,
  status        text NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending', 'in_progress', 'completed', 'blocked')),
  assigned_to   uuid REFERENCES users(id) ON DELETE SET NULL,
  assignment_group_id uuid REFERENCES assignment_groups(id) ON DELETE SET NULL,
  cause_notes   text,
  workaround    text,
  proposed_fix  text,
  due_date      timestamptz,
  completed_at  timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_problem_tasks_problem ON problem_tasks(tenant_id, problem_id, status);
CREATE INDEX idx_problem_tasks_assigned_to ON problem_tasks(tenant_id, assigned_to, status);

CREATE TABLE problem_recurrence_scans (
  tenant_id        uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  scanned_at       timestamptz NOT NULL,
  candidate_count  integer NOT NULL DEFAULT 0
);

CREATE TABLE problem_recurrence_candidates (
  id                      uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id               uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  seed_incident_id        uuid NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  representative_title    text NOT NULL,
  configuration_item_id   uuid REFERENCES configuration_items(id) ON DELETE SET NULL,
  service_id              uuid REFERENCES services(id) ON DELETE SET NULL,
  incident_ids            uuid[] NOT NULL,
  incidents               jsonb NOT NULL,
  incident_count          integer NOT NULL,
  avg_similarity          double precision NOT NULL,
  scanned_at              timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, seed_incident_id)
);
CREATE INDEX idx_problem_recurrence_candidates_tenant
  ON problem_recurrence_candidates(tenant_id, incident_count DESC, avg_similarity DESC);

CREATE TRIGGER trg_knowledge_categories_updated_at
  BEFORE UPDATE ON knowledge_categories
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER trg_knowledge_articles_updated_at
  BEFORE UPDATE ON knowledge_articles
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER trg_knowledge_category_translations_updated_at
  BEFORE UPDATE ON knowledge_category_translations
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER trg_knowledge_article_translations_updated_at
  BEFORE UPDATE ON knowledge_article_translations
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER trg_kb_approval_workflows_updated_at
  BEFORE UPDATE ON kb_approval_workflows
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER trg_problems_updated_at
  BEFORE UPDATE ON problems
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER trg_known_errors_updated_at
  BEFORE UPDATE ON known_errors
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER trg_problem_tasks_updated_at
  BEFORE UPDATE ON problem_tasks
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ============================================================
-- CHANGE MANAGEMENT
-- ============================================================

CREATE TYPE change_status_enum AS ENUM (
  'draft',
  'assessment',
  'pending_approval',
  'approved',
  'rejected',
  'planning',
  'scheduled',
  'implementing',
  'implemented',
  'reviewing',
  'closed',
  'cancelled'
);

CREATE TYPE change_stage_enum AS ENUM (
  'request',
  'assessment',
  'approval',
  'planning',
  'implementation',
  'review'
);

CREATE TYPE change_risk_enum AS ENUM ('low', 'medium', 'high', 'very_high');
CREATE TYPE change_priority_enum AS ENUM ('low', 'medium', 'high', 'critical');
CREATE TYPE approval_status_enum AS ENUM ('pending', 'approved', 'rejected', 'waived');

CREATE SEQUENCE IF NOT EXISTS change_number_seq START 1;

CREATE TABLE change_types (
  id                         uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id                  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name                       text NOT NULL,
  description                text,
  requires_cab_approval      boolean NOT NULL DEFAULT true,
  requires_manager_approval  boolean NOT NULL DEFAULT true,
  auto_approve               boolean NOT NULL DEFAULT false,
  default_risk_level         change_risk_enum NOT NULL DEFAULT 'medium',
  max_implementation_hours   integer,
  allowed_stages             change_stage_enum[] NOT NULL DEFAULT ARRAY[
    'request'::change_stage_enum,
    'assessment'::change_stage_enum,
    'approval'::change_stage_enum,
    'planning'::change_stage_enum,
    'implementation'::change_stage_enum,
    'review'::change_stage_enum
  ],
  approval_config            jsonb NOT NULL DEFAULT '{"required_approvals": 1, "allow_emergency_bypass": false}'::jsonb,
  is_active                  boolean NOT NULL DEFAULT true,
  created_at                 timestamptz NOT NULL DEFAULT now(),
  updated_at                 timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, name)
);

CREATE TABLE standard_changes (
  id                             uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id                      uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  change_type_id                 uuid NOT NULL REFERENCES change_types(id) ON DELETE RESTRICT,
  name                           text NOT NULL,
  description                    text,
  category                       text,
  implementation_plan_template   text,
  backout_plan_template          text,
  test_plan_template             text,
  pre_assessed_risk              change_risk_enum NOT NULL DEFAULT 'low',
  automated                      boolean NOT NULL DEFAULT false,
  automation_script              text,
  usage_count                    integer NOT NULL DEFAULT 0,
  success_rate                   numeric(5,2),
  is_active                      boolean NOT NULL DEFAULT true,
  created_at                     timestamptz NOT NULL DEFAULT now(),
  updated_at                     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE cab_meetings (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  title         text NOT NULL,
  scheduled_at  timestamptz NOT NULL,
  duration_min  integer NOT NULL DEFAULT 60,
  status        text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'completed', 'cancelled')),
  minutes       text,
  created_by    uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE changes (
  id                        uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id                 uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  number                    text NOT NULL,
  change_type_id            uuid NOT NULL REFERENCES change_types(id) ON DELETE RESTRICT,
  standard_change_id        uuid REFERENCES standard_changes(id) ON DELETE SET NULL,
  category                  text,
  is_active                 boolean NOT NULL DEFAULT true,
  title                     text NOT NULL,
  description               text NOT NULL,
  reason_for_change         text NOT NULL,
  stage                     change_stage_enum NOT NULL DEFAULT 'request',
  status                    change_status_enum NOT NULL DEFAULT 'draft',
  risk_level                change_risk_enum NOT NULL DEFAULT 'medium',
  risk_score                numeric(10, 2),
  impact                    text NOT NULL DEFAULT 'medium',
  impact_description        text,
  implementation_plan       text NOT NULL,
  backout_plan              text NOT NULL,
  test_plan                 text,
  requested_by              uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  assigned_to               uuid REFERENCES users(id) ON DELETE SET NULL,
  assignment_group_id       uuid REFERENCES assignment_groups(id) ON DELETE SET NULL,
  service_id                uuid REFERENCES services(id) ON DELETE SET NULL,
  scheduled_start           timestamptz,
  scheduled_end             timestamptz,
  actual_start              timestamptz,
  actual_end                timestamptz,
  downtime_required         boolean NOT NULL DEFAULT false,
  maintenance_window        text,
  implementation_notes      text,
  success                   boolean,
  failure_category          text
                            CHECK (failure_category IS NULL OR failure_category IN (
                              'incomplete', 'caused_incident', 'rolled_back', 'exceeded_window', 'other'
                            )),
  planned_downtime_minutes  integer CHECK (planned_downtime_minutes IS NULL OR planned_downtime_minutes >= 0),
  actual_downtime_minutes   integer,
  related_problem_id        uuid REFERENCES problems(id) ON DELETE SET NULL,
  related_incident_id       uuid REFERENCES incidents(id) ON DELETE SET NULL,
  priority                  change_priority_enum NOT NULL DEFAULT 'medium',
  business_justification    text,
  estimated_cost            numeric(12,2),
  review_notes              text,
  sla_due_at                timestamptz,
  sla_breached              boolean NOT NULL DEFAULT false,
  conflict_summary          jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at                timestamptz NOT NULL DEFAULT now(),
  updated_at                timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, number)
);

CREATE TABLE change_cis (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  change_id   uuid NOT NULL REFERENCES changes(id) ON DELETE CASCADE,
  ci_id       uuid NOT NULL REFERENCES configuration_items(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, change_id, ci_id)
);

CREATE TABLE change_approvals (
  id                  uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id           uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  change_id           uuid NOT NULL REFERENCES changes(id) ON DELETE CASCADE,
  approval_type       text NOT NULL CHECK (approval_type IN ('manager', 'cab', 'technical', 'security', 'business')),
  status              approval_status_enum NOT NULL DEFAULT 'pending',
  approver_user_id    uuid REFERENCES users(id) ON DELETE SET NULL,
  approver_group_id   uuid REFERENCES assignment_groups(id) ON DELETE SET NULL,
  decided_by          uuid REFERENCES users(id) ON DELETE SET NULL,
  decision_notes      text,
  due_at              timestamptz,
  decided_at          timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE cab_meeting_changes (
  id              uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  cab_meeting_id  uuid NOT NULL REFERENCES cab_meetings(id) ON DELETE CASCADE,
  change_id       uuid NOT NULL REFERENCES changes(id) ON DELETE CASCADE,
  decision        text CHECK (decision IN ('approved', 'rejected', 'deferred')),
  notes           text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, cab_meeting_id, change_id)
);

CREATE TABLE change_blackouts (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name        text NOT NULL,
  start_date  timestamptz NOT NULL,
  end_date    timestamptz NOT NULL,
  reason      text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date > start_date)
);

CREATE TABLE change_conflicts (
  id                 uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id          uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  change_id          uuid NOT NULL REFERENCES changes(id) ON DELETE CASCADE,
  conflicting_change_id uuid REFERENCES changes(id) ON DELETE CASCADE,
  conflict_type      text NOT NULL CHECK (conflict_type IN ('schedule_overlap', 'ci_overlap', 'blackout_window', 'dependency_conflict')),
  severity           text NOT NULL DEFAULT 'warning' CHECK (severity IN ('warning', 'blocking')),
  details            text,
  created_at         timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE change_risk_questions (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  prompt      text NOT NULL,
  weight      numeric(8, 2) NOT NULL DEFAULT 1 CHECK (weight > 0),
  sort_order  integer NOT NULL DEFAULT 0,
  is_active   boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE change_risk_answers (
  id           uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  change_id    uuid NOT NULL REFERENCES changes(id) ON DELETE CASCADE,
  question_id  uuid NOT NULL REFERENCES change_risk_questions(id) ON DELETE CASCADE,
  score        integer NOT NULL CHECK (score >= 0 AND score <= 5),
  answer_text  text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, change_id, question_id)
);

CREATE INDEX idx_change_types_tenant_name ON change_types(tenant_id, name, is_active);
CREATE INDEX idx_change_types_approval_config_gin ON change_types USING gin (approval_config);
CREATE INDEX idx_standard_changes_tenant ON standard_changes(tenant_id, is_active, created_at DESC);
CREATE INDEX idx_cab_meetings_tenant_time ON cab_meetings(tenant_id, scheduled_at DESC);
CREATE INDEX idx_changes_tenant_status ON changes(tenant_id, status, updated_at DESC);
CREATE INDEX idx_changes_tenant_stage ON changes(tenant_id, stage, updated_at DESC);
CREATE INDEX idx_changes_tenant_risk ON changes(tenant_id, risk_level, priority, updated_at DESC);
CREATE INDEX idx_changes_type ON changes(tenant_id, change_type_id);
CREATE INDEX idx_changes_assignment_group ON changes(tenant_id, assignment_group_id);
CREATE INDEX idx_changes_service ON changes(tenant_id, service_id);
CREATE INDEX idx_changes_assigned_to ON changes(tenant_id, assigned_to);
CREATE INDEX idx_changes_requested_by ON changes(tenant_id, requested_by);
CREATE INDEX idx_changes_scheduled_window ON changes(tenant_id, scheduled_start, scheduled_end);
CREATE INDEX idx_changes_related_incident ON changes(tenant_id, related_incident_id);
CREATE INDEX idx_changes_related_problem ON changes(tenant_id, related_problem_id);
CREATE INDEX idx_changes_search_number ON changes USING gin (number gin_trgm_ops);
CREATE INDEX idx_changes_search_title ON changes USING gin (title gin_trgm_ops);
CREATE INDEX idx_changes_search_desc ON changes USING gin (description gin_trgm_ops);
CREATE INDEX idx_changes_sla_due_at ON changes(tenant_id, sla_due_at) WHERE sla_due_at IS NOT NULL;
CREATE INDEX idx_changes_conflict_summary_gin ON changes USING gin (conflict_summary);
CREATE INDEX idx_change_approvals_change ON change_approvals(tenant_id, change_id, status);
CREATE INDEX idx_change_approvals_approver_user ON change_approvals(tenant_id, approver_user_id, status);
CREATE INDEX idx_change_approvals_approver_group ON change_approvals(tenant_id, approver_group_id, status);
CREATE INDEX idx_change_cis_change ON change_cis(tenant_id, change_id);
CREATE INDEX idx_change_cis_ci ON change_cis(tenant_id, ci_id);
CREATE INDEX idx_cab_meeting_changes_meeting ON cab_meeting_changes(tenant_id, cab_meeting_id);
CREATE INDEX idx_cab_meeting_changes_change ON cab_meeting_changes(tenant_id, change_id);
CREATE INDEX idx_change_blackouts_window ON change_blackouts(tenant_id, start_date, end_date);
CREATE INDEX idx_change_conflicts_change ON change_conflicts(tenant_id, change_id, severity, created_at DESC);
CREATE INDEX idx_change_risk_questions_tenant ON change_risk_questions(tenant_id, is_active, sort_order);
CREATE INDEX idx_change_risk_answers_change ON change_risk_answers(tenant_id, change_id);
CREATE INDEX idx_changes_risk_score ON changes(tenant_id, risk_score);

CREATE SEQUENCE IF NOT EXISTS change_task_number_seq START 1;

CREATE TABLE standard_change_task_templates (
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
CREATE INDEX idx_standard_change_task_templates_template
  ON standard_change_task_templates(tenant_id, standard_change_id, phase, sort_order);

CREATE TABLE change_tasks (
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
CREATE INDEX idx_change_tasks_change ON change_tasks(tenant_id, change_id, phase, sort_order);
CREATE INDEX idx_change_tasks_assigned_to ON change_tasks(tenant_id, assigned_to, status);

-- Change collaboration (journal + field audit)
CREATE TABLE change_journal (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  change_id   uuid NOT NULL REFERENCES changes(id) ON DELETE CASCADE,
  author_id   uuid NOT NULL REFERENCES users(id),
  entry_type  text NOT NULL DEFAULT 'comment'
              CHECK (entry_type IN ('comment', 'work_note', 'state_change', 'assignment')),
  content     text NOT NULL,
  is_customer_visible boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_change_journal_change
  ON change_journal(tenant_id, change_id, created_at DESC);

CREATE TABLE change_audit (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  change_id   uuid NOT NULL REFERENCES changes(id) ON DELETE CASCADE,
  actor_id    uuid NOT NULL REFERENCES users(id),
  field_name  text NOT NULL,
  old_value   text,
  new_value   text,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_change_audit_change
  ON change_audit(tenant_id, change_id, created_at DESC);
CREATE INDEX idx_change_audit_field
  ON change_audit(tenant_id, change_id, field_name, created_at DESC);

CREATE TRIGGER trg_change_types_updated_at
  BEFORE UPDATE ON change_types
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER trg_standard_changes_updated_at
  BEFORE UPDATE ON standard_changes
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER trg_changes_updated_at
  BEFORE UPDATE ON changes
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER trg_change_approvals_updated_at
  BEFORE UPDATE ON change_approvals
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER trg_change_risk_questions_updated_at
  BEFORE UPDATE ON change_risk_questions
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER trg_change_risk_answers_updated_at
  BEFORE UPDATE ON change_risk_answers
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER trg_standard_change_task_templates_updated_at
  BEFORE UPDATE ON standard_change_task_templates
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER trg_change_tasks_updated_at
  BEFORE UPDATE ON change_tasks
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER trg_change_blackouts_updated_at
  BEFORE UPDATE ON change_blackouts
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER trg_cab_meetings_updated_at
  BEFORE UPDATE ON cab_meetings
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ============================================================
-- RELEASE MANAGEMENT
-- ============================================================

CREATE TABLE releases (
  id                      uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id               uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  number                  text NOT NULL,
  title                   text NOT NULL,
  description             text,
  status                  text NOT NULL DEFAULT 'planned',
  release_type            text NOT NULL DEFAULT 'minor',
  risk_level              text NOT NULL DEFAULT 'medium',
  planned_start           timestamptz,
  planned_end             timestamptz,
  deployed_at             timestamptz,
  owner_user_id           uuid REFERENCES users(id) ON DELETE SET NULL,
  change_id               uuid REFERENCES changes(id) ON DELETE SET NULL,
  validation_notes        text,
  rollback_plan           text,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, number),
  CONSTRAINT releases_status_check CHECK (status IN ('planned', 'in_progress', 'deployed', 'cancelled')),
  CONSTRAINT releases_release_type_check CHECK (release_type IN ('major', 'minor', 'emergency')),
  CONSTRAINT releases_risk_level_check CHECK (risk_level IN ('low', 'medium', 'high'))
);
CREATE INDEX idx_releases_tenant_status ON releases(tenant_id, status, planned_start);
CREATE TRIGGER trg_releases_updated_at
  BEFORE UPDATE ON releases
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TABLE release_changes (
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  release_id  uuid NOT NULL REFERENCES releases(id) ON DELETE CASCADE,
  change_id   uuid NOT NULL REFERENCES changes(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (release_id, change_id)
);
CREATE INDEX idx_release_changes_change ON release_changes(tenant_id, change_id);

CREATE TABLE release_cis (
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  release_id  uuid NOT NULL REFERENCES releases(id) ON DELETE CASCADE,
  ci_id       uuid NOT NULL REFERENCES configuration_items(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (release_id, ci_id)
);
CREATE INDEX idx_release_cis_ci ON release_cis(tenant_id, ci_id);

CREATE TABLE release_environments (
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
CREATE INDEX idx_release_environments_release ON release_environments(tenant_id, release_id, sort_order);
CREATE TRIGGER trg_release_environments_updated_at
  BEFORE UPDATE ON release_environments
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ============================================================
-- CONTINUAL IMPROVEMENT
-- ============================================================

CREATE SEQUENCE improvement_number_seq START 1;

CREATE TABLE improvements (
  id                  uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id           uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  number              text NOT NULL,
  title               text NOT NULL,
  description         text,
  status              text NOT NULL DEFAULT 'registered'
                      CHECK (status IN ('registered', 'in_progress', 'done', 'cancelled')),
  source_type         text NOT NULL DEFAULT 'manual'
                      CHECK (source_type IN ('manual', 'postmortem', 'change', 'problem')),
  major_incident_id   uuid REFERENCES major_incidents(id) ON DELETE SET NULL,
  action_item_id      uuid,
  change_id           uuid REFERENCES changes(id) ON DELETE SET NULL,
  problem_id          uuid REFERENCES problems(id) ON DELETE SET NULL,
  owner_user_id       uuid REFERENCES users(id) ON DELETE SET NULL,
  created_by          uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, number)
);
CREATE INDEX idx_improvements_tenant_status ON improvements(tenant_id, status, updated_at DESC);
CREATE UNIQUE INDEX uq_improvements_postmortem_action
  ON improvements(tenant_id, major_incident_id, action_item_id)
  WHERE source_type = 'postmortem' AND action_item_id IS NOT NULL;
CREATE UNIQUE INDEX uq_improvements_change
  ON improvements(tenant_id, change_id)
  WHERE source_type = 'change' AND change_id IS NOT NULL;
CREATE UNIQUE INDEX uq_improvements_problem
  ON improvements(tenant_id, problem_id)
  WHERE source_type = 'problem' AND problem_id IS NOT NULL;
CREATE TRIGGER trg_improvements_updated_at
  BEFORE UPDATE ON improvements
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TABLE improvement_journal (
  id              uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  improvement_id  uuid NOT NULL REFERENCES improvements(id) ON DELETE CASCADE,
  author_id       uuid NOT NULL REFERENCES users(id),
  entry_type      text NOT NULL DEFAULT 'comment'
                  CHECK (entry_type IN ('comment', 'work_note', 'state_change')),
  content         text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_improvement_journal_improvement
  ON improvement_journal(improvement_id, created_at DESC);

-- Seed change types
INSERT INTO change_types (
  id, tenant_id, name, description,
  requires_cab_approval, requires_manager_approval, auto_approve,
  default_risk_level, max_implementation_hours, approval_config
) VALUES
  (
    'a9000000-0000-0000-0000-000000000001',
    'a0000000-0000-0000-0000-000000000001',
    'standard',
    'Pre-approved low-risk changes',
    false, false, true,
    'low', 8,
    '{"required_approvals": 0, "allow_emergency_bypass": true, "required_steps": ["request", "planning", "implementation", "review"]}'::jsonb
  ),
  (
    'a9000000-0000-0000-0000-000000000002',
    'a0000000-0000-0000-0000-000000000001',
    'normal',
    'Regular change requiring formal approvals',
    true, true, false,
    'medium', 24,
    '{"required_approvals": 2, "allow_emergency_bypass": false, "required_steps": ["request", "assessment", "approval", "planning", "implementation", "review"]}'::jsonb
  ),
  (
    'a9000000-0000-0000-0000-000000000003',
    'a0000000-0000-0000-0000-000000000001',
    'emergency',
    'Expedited changes for critical outages',
    false, true, false,
    'high', 4,
    '{"required_approvals": 1, "allow_emergency_bypass": true, "required_steps": ["request", "assessment", "implementation", "review"]}'::jsonb
  );


INSERT INTO change_risk_questions (tenant_id, prompt, weight, sort_order, is_active) VALUES
  ('a0000000-0000-0000-0000-000000000001', 'How severe is the business impact if this change fails?', 2.0, 10, true),
  ('a0000000-0000-0000-0000-000000000001', 'How many users or services are affected?', 1.5, 20, true),
  ('a0000000-0000-0000-0000-000000000001', 'How complex or novel is the implementation?', 1.5, 30, true),
  ('a0000000-0000-0000-0000-000000000001', 'How weak is the backout / test coverage? (0 = strong, 5 = none)', 1.0, 40, true),
  ('a0000000-0000-0000-0000-000000000001', 'How risky is the timing (peak hours, freeze window, dependencies)?', 1.0, 50, true);

INSERT INTO standard_changes (
  id, tenant_id, change_type_id, name, description, category,
  implementation_plan_template, backout_plan_template, test_plan_template,
  pre_assessed_risk, automated, usage_count, success_rate, is_active
) VALUES
  (
    'aa000000-0000-0000-0000-000000000001',
    'a0000000-0000-0000-0000-000000000001',
    'a9000000-0000-0000-0000-000000000001',
    'Restart Application Service',
    'Controlled restart of application service in maintenance window',
    'application',
    '1) Notify stakeholders 2) Drain traffic 3) Restart service 4) Validate health checks',
    'Rollback by starting previous stable service version and restoring traffic',
    'Run smoke test and confirm key transactions complete successfully',
    'low', false, 32, 99.20, true
  ),
  (
    'aa000000-0000-0000-0000-000000000002',
    'a0000000-0000-0000-0000-000000000001',
    'a9000000-0000-0000-0000-000000000001',
    'Firewall Rule Update',
    'Standard network ACL rule update',
    'infrastructure',
    '1) Validate request 2) Apply rule in staged order 3) Verify connectivity',
    'Revert to previous ACL snapshot',
    'Connectivity test from source and destination segments',
    'low', false, 18, 97.50, true
  );

INSERT INTO cab_meetings (
  id, tenant_id, title, scheduled_at, duration_min, status, created_by
) VALUES (
  'ab000000-0000-0000-0000-000000000001',
  'a0000000-0000-0000-0000-000000000001',
  'Weekly CAB',
  now() + interval '7 day',
  90,
  'scheduled',
  'b0000000-0000-0000-0000-000000000001'
);

INSERT INTO changes (
  id, tenant_id, number, change_type_id, category, title, description, reason_for_change,
  stage, status, risk_level, impact, impact_description,
  implementation_plan, backout_plan, test_plan,
  requested_by, assigned_to, assignment_group_id,
  scheduled_start, scheduled_end, downtime_required, maintenance_window,
  related_problem_id, priority, business_justification, estimated_cost
) VALUES (
  'ac000000-0000-0000-0000-000000000001',
  'a0000000-0000-0000-0000-000000000001',
  'CHG0000001',
  'a9000000-0000-0000-0000-000000000002',
  'infrastructure',
  'Database Index Maintenance',
  'Add performance indexes to reduce incident response latency.',
  'Repeated incident spikes require permanent optimization.',
  'approval',
  'pending_approval',
  'medium',
  'medium',
  'Minor performance impact during maintenance window.',
  'Apply index DDL in rolling manner and validate query plans.',
  'Drop newly added indexes and restore previous execution plans.',
  'Run representative report/query performance checks.',
  'b0000000-0000-0000-0000-000000000002',
  'b0000000-0000-0000-0000-000000000002',
  'a5000000-0000-0000-0000-000000000002',
  now() + interval '2 day',
  now() + interval '2 day 2 hour',
  false,
  'after_hours',
  NULL,
  'medium',
  'Stabilize SLA performance for critical reports.',
  1200.00
);

-- Seeded CHG0000001 must advance the sequence or the first create collides (unique tenant+number → 500).
-- Releases share change_number_seq for REL… numbers, so include both tables.
SELECT setval(
  'change_number_seq',
  GREATEST(
    1,
    COALESCE((
      SELECT MAX(NULLIF(regexp_replace(number, '[^0-9]', '', 'g'), '')::bigint)
      FROM (
        SELECT number FROM changes
        UNION ALL
        SELECT number FROM releases
      ) nums
    ), 1)
  ),
  true
);

INSERT INTO change_approvals (
  tenant_id, change_id, approval_type, status, approver_user_id, decision_notes
) VALUES
  ('a0000000-0000-0000-0000-000000000001', 'ac000000-0000-0000-0000-000000000001', 'manager', 'pending', 'b0000000-0000-0000-0000-000000000001', NULL),
  ('a0000000-0000-0000-0000-000000000001', 'ac000000-0000-0000-0000-000000000001', 'cab', 'pending', NULL, NULL);

INSERT INTO knowledge_bases (id, tenant_id, name, description) VALUES
  ('cb000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'Knowledge', 'Default knowledge base');

INSERT INTO knowledge_categories (tenant_id, knowledge_base_id, name, description) VALUES
  ('a0000000-0000-0000-0000-000000000001', 'cb000000-0000-0000-0000-000000000001', 'Incidents', 'Known issues, troubleshooting and workarounds'),
  ('a0000000-0000-0000-0000-000000000001', 'cb000000-0000-0000-0000-000000000001', 'Services', 'Service-specific procedures and FAQs');

INSERT INTO incident_categories (id, tenant_id, name, description) VALUES
  ('1c000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'Hardware', 'Hardware and peripherals'),
  ('1c000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000001', 'Software', 'Applications and OS'),
  ('1c000000-0000-0000-0000-000000000003', 'a0000000-0000-0000-0000-000000000001', 'Network', 'Connectivity and network services');

INSERT INTO incident_categories (tenant_id, name, description, parent_id) VALUES
  ('a0000000-0000-0000-0000-000000000001', 'Laptop', 'Laptop hardware', '1c000000-0000-0000-0000-000000000001'),
  ('a0000000-0000-0000-0000-000000000001', 'Desktop', 'Desktop hardware', '1c000000-0000-0000-0000-000000000001'),
  ('a0000000-0000-0000-0000-000000000001', 'Email', 'Email client or mailbox', '1c000000-0000-0000-0000-000000000002'),
  ('a0000000-0000-0000-0000-000000000001', 'VPN', 'VPN access issues', '1c000000-0000-0000-0000-000000000003');

INSERT INTO incident_resolution_codes (tenant_id, code, label) VALUES
  ('a0000000-0000-0000-0000-000000000001', 'solved_permanently', 'Solved permanently'),
  ('a0000000-0000-0000-0000-000000000001', 'solved_workaround', 'Solved with workaround'),
  ('a0000000-0000-0000-0000-000000000001', 'not_reproducible', 'Not reproducible'),
  ('a0000000-0000-0000-0000-000000000001', 'cancelled_by_user', 'Cancelled by user'),
  ('a0000000-0000-0000-0000-000000000001', 'duplicate', 'Duplicate');

-- NOTIFICATIONS
CREATE TABLE notifications (
  id          uuid        PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id     uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type        text        NOT NULL,  -- 'assignment' | 'mention' | 'sla_warning'
  title       text        NOT NULL,
  body        text,
  entity_type text,                  -- 'incident' | 'change' | 'problem' etc.
  entity_id   uuid,
  is_active   boolean     NOT NULL DEFAULT true,
  is_read     boolean     NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, tenant_id, is_active, is_read);
CREATE INDEX IF NOT EXISTS idx_notifications_tenant ON notifications(tenant_id, created_at DESC);

CREATE TABLE notification_rules (
  id                 uuid        PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id          uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  external_key        text,
  name               text        NOT NULL,
  description        text,
  entity_type        text        NOT NULL DEFAULT 'incident',
  trigger_key        text        NOT NULL,
  recipient_type     text        NOT NULL, -- caller | assignee | requester | requested_for | requested_by | reported_by | author | assignment_group_manager | specific_user | assignment_group_members
  recipient_user_id  uuid        REFERENCES users(id) ON DELETE SET NULL,
  recipient_group_id uuid        REFERENCES assignment_groups(id) ON DELETE SET NULL,
  channels           text[]      NOT NULL DEFAULT ARRAY['in_app']::text[],
  title_template     text        NOT NULL,
  body_template      text,
  email_footer_mode  text        NOT NULL DEFAULT 'tenant_default'
                     CHECK (email_footer_mode IN ('tenant_default', 'none', 'specific')),
  email_footer_id    uuid,
  is_active          boolean     NOT NULL DEFAULT true,
  sort_order         int         NOT NULL DEFAULT 100,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_notification_rules_tenant ON notification_rules(tenant_id, entity_type, trigger_key, is_active, sort_order);
CREATE UNIQUE INDEX IF NOT EXISTS uq_notification_rules_tenant_external_key ON notification_rules(tenant_id, external_key);
CREATE TRIGGER trg_notification_rules_updated_at
  BEFORE UPDATE ON notification_rules
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TABLE notification_rule_templates (
  id                    uuid        PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id             uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  notification_rule_id  uuid        NOT NULL REFERENCES notification_rules(id) ON DELETE CASCADE,
  locale                text        NOT NULL,
  title_template        text        NOT NULL,
  body_template         text,
  body_html_template    text,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, notification_rule_id, locale)
);
CREATE INDEX IF NOT EXISTS idx_notification_rule_templates_lookup
  ON notification_rule_templates(tenant_id, notification_rule_id, locale);
CREATE TRIGGER trg_notification_rule_templates_updated_at
  BEFORE UPDATE ON notification_rule_templates
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TABLE notification_email_deliveries (
  id                    uuid        PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id             uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  notification_rule_id  uuid        REFERENCES notification_rules(id) ON DELETE SET NULL,
  recipient_user_id     uuid        REFERENCES users(id) ON DELETE SET NULL,
  recipient_email       text        NOT NULL,
  recipient_locale      text        NOT NULL DEFAULT 'en',
  entity_type           text        NOT NULL,
  entity_id             uuid        NOT NULL,
  trigger_key           text        NOT NULL,
  template_locale       text        NOT NULL,
  subject               text        NOT NULL,
  body_text             text,
  body_html             text,
  status                text        NOT NULL DEFAULT 'queued',
  provider              text        NOT NULL DEFAULT 'smtp',
  provider_message_id   text,
  retry_count           int         NOT NULL DEFAULT 0,
  last_error            text,
  sent_at               timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_notification_email_deliveries_lookup
  ON notification_email_deliveries(tenant_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notification_email_deliveries_entity
  ON notification_email_deliveries(tenant_id, entity_type, entity_id, trigger_key);
CREATE TRIGGER trg_notification_email_deliveries_updated_at
  BEFORE UPDATE ON notification_email_deliveries
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TABLE notification_email_footers (
  id          uuid        PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name        text        NOT NULL,
  is_default  boolean     NOT NULL DEFAULT false,
  is_active   boolean     NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT notification_email_footers_name_nonempty CHECK (char_length(trim(name)) > 0),
  UNIQUE (tenant_id, name)
);
CREATE UNIQUE INDEX uq_notification_email_footers_tenant_default
  ON notification_email_footers(tenant_id)
  WHERE is_default;
CREATE INDEX idx_notification_email_footers_tenant
  ON notification_email_footers(tenant_id, is_active, is_default);
CREATE TRIGGER trg_notification_email_footers_updated_at
  BEFORE UPDATE ON notification_email_footers
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TABLE notification_email_footer_templates (
  id          uuid        PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  footer_id   uuid        NOT NULL REFERENCES notification_email_footers(id) ON DELETE CASCADE,
  locale      text        NOT NULL,
  body_text   text,
  body_html   text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, footer_id, locale)
);
CREATE INDEX idx_notification_email_footer_templates_lookup
  ON notification_email_footer_templates(tenant_id, footer_id, locale);
CREATE TRIGGER trg_notification_email_footer_templates_updated_at
  BEFORE UPDATE ON notification_email_footer_templates
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

ALTER TABLE notification_rules
  ADD CONSTRAINT notification_rules_email_footer_id_fkey
  FOREIGN KEY (email_footer_id) REFERENCES notification_email_footers(id) ON DELETE SET NULL;

CREATE TYPE notification_webhook_channel AS ENUM ('slack', 'teams');

CREATE TABLE tenant_notification_webhooks (
  id               uuid        PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id        uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  channel          notification_webhook_channel NOT NULL,
  name             text        NOT NULL,
  webhook_url      text        NOT NULL,
  reply_channel_id text,
  api_token        text,
  signing_secret   text,
  is_active        boolean     NOT NULL DEFAULT true,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT tenant_notification_webhooks_name_nonempty CHECK (char_length(trim(name)) > 0),
  CONSTRAINT tenant_notification_webhooks_url_nonempty CHECK (char_length(trim(webhook_url)) > 0)
);
CREATE INDEX idx_tenant_notification_webhooks_tenant_channel
  ON tenant_notification_webhooks(tenant_id, channel, is_active);
CREATE TRIGGER trg_tenant_notification_webhooks_updated_at
  BEFORE UPDATE ON tenant_notification_webhooks
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TABLE chat_threads (
  id                 uuid        PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id          uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  webhook_id         uuid        NOT NULL REFERENCES tenant_notification_webhooks(id) ON DELETE CASCADE,
  channel            notification_webhook_channel NOT NULL,
  entity_type        text        NOT NULL CHECK (entity_type = 'incident'),
  entity_id          uuid        NOT NULL,
  entity_number      text        NOT NULL,
  external_thread_id text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, webhook_id, entity_type, entity_id)
);
CREATE UNIQUE INDEX chat_threads_external_thread
  ON chat_threads (tenant_id, channel, external_thread_id)
  WHERE external_thread_id IS NOT NULL;
CREATE TRIGGER trg_chat_threads_updated_at
  BEFORE UPDATE ON chat_threads
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TABLE chat_inbound_receipts (
  tenant_id         uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  channel           notification_webhook_channel NOT NULL,
  external_event_id text        NOT NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, channel, external_event_id)
);

CREATE TABLE migration_runs (
  id                     uuid        PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id              uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  source                 text        NOT NULL CHECK (source IN ('servicenow')),
  instance_url           text        NOT NULL,
  credential_slug        text        NOT NULL,
  options                jsonb       NOT NULL DEFAULT '{}'::jsonb,
  status                 text        NOT NULL DEFAULT 'queued'
                         CHECK (status IN ('queued', 'extracting', 'transforming', 'ready', 'applying', 'applied', 'failed')),
  progress               jsonb       NOT NULL DEFAULT '{}'::jsonb,
  snapshot               jsonb,
  package                jsonb,
  report                 jsonb,
  error                  text,
  config_package_run_id  uuid        REFERENCES config_deployment_runs(id) ON DELETE SET NULL,
  created_by             uuid        REFERENCES users(id) ON DELETE SET NULL,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  completed_at           timestamptz
);
CREATE INDEX idx_migration_runs_tenant_created ON migration_runs (tenant_id, created_at DESC);
CREATE UNIQUE INDEX uq_migration_runs_one_active
  ON migration_runs (tenant_id)
  WHERE status IN ('queued', 'extracting', 'transforming', 'applying');
CREATE TRIGGER trg_migration_runs_updated_at
  BEFORE UPDATE ON migration_runs
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE SEQUENCE alert_number_seq START 1000;

CREATE TABLE events (
  id                     uuid        PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id              uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  source                 text        NOT NULL,
  external_event_id      text,
  fingerprint            text        NOT NULL,
  status                 text        NOT NULL CHECK (status IN ('firing', 'resolved')),
  severity               text        NOT NULL,
  title                  text        NOT NULL,
  labels                 jsonb       NOT NULL DEFAULT '{}',
  payload                jsonb       NOT NULL DEFAULT '{}',
  source_url             text,
  configuration_item_id  uuid        REFERENCES configuration_items(id) ON DELETE SET NULL,
  alert_id               uuid,
  occurred_at            timestamptz,
  received_at            timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX events_external_id
  ON events (tenant_id, source, external_event_id)
  WHERE external_event_id IS NOT NULL;
CREATE INDEX idx_events_received ON events (tenant_id, received_at DESC);

CREATE TABLE alerts (
  id                     uuid        PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id              uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  number                 text        NOT NULL,
  source                 text        NOT NULL,
  fingerprint            text        NOT NULL,
  status                 text        NOT NULL CHECK (status IN ('firing', 'resolved')),
  severity               text        NOT NULL,
  title                  text        NOT NULL,
  labels                 jsonb       NOT NULL DEFAULT '{}',
  source_url             text,
  configuration_item_id  uuid        REFERENCES configuration_items(id) ON DELETE SET NULL,
  event_count            integer     NOT NULL DEFAULT 1,
  first_seen_at          timestamptz NOT NULL DEFAULT now(),
  last_seen_at           timestamptz NOT NULL DEFAULT now(),
  resolved_at            timestamptz,
  definition_id          uuid,
  incident_id            uuid        REFERENCES incidents(id) ON DELETE SET NULL,
  workflow_id            text,
  suppressed_reason      text,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, number)
);
CREATE UNIQUE INDEX alerts_one_firing_episode
  ON alerts (tenant_id, source, fingerprint)
  WHERE status = 'firing';
CREATE INDEX idx_alerts_ci ON alerts (tenant_id, configuration_item_id, first_seen_at DESC);
CREATE INDEX idx_alerts_status ON alerts (tenant_id, status, last_seen_at DESC);
CREATE TRIGGER trg_alerts_updated_at
  BEFORE UPDATE ON alerts
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TABLE alert_definitions (
  id                   uuid        PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id            uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name                 text        NOT NULL,
  description          text,
  is_active            boolean     NOT NULL DEFAULT true,
  sort_order           integer     NOT NULL DEFAULT 100,
  source               text,
  severity             text,
  match_labels         jsonb       NOT NULL DEFAULT '{}',
  severity_map         jsonb,
  action               text        NOT NULL DEFAULT 'none'
                       CHECK (action IN ('none', 'incident', 'workflow')),
  assignment_group_id  uuid        REFERENCES assignment_groups(id) ON DELETE SET NULL,
  impact               text        CHECK (impact IS NULL OR impact IN ('low', 'medium', 'high')),
  urgency              text        CHECK (urgency IS NULL OR urgency IN ('low', 'medium', 'high')),
  workflow_key         text,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_alert_definitions_active
  ON alert_definitions (tenant_id, is_active, sort_order);
CREATE TRIGGER trg_alert_definitions_updated_at
  BEFORE UPDATE ON alert_definitions
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

ALTER TABLE events
  ADD CONSTRAINT events_alert_id_fkey
  FOREIGN KEY (alert_id) REFERENCES alerts(id) ON DELETE SET NULL;
CREATE INDEX idx_events_alert ON events (alert_id);
ALTER TABLE alerts
  ADD CONSTRAINT alerts_definition_id_fkey
  FOREIGN KEY (definition_id) REFERENCES alert_definitions(id) ON DELETE SET NULL;

INSERT INTO alert_definitions (tenant_id, name, severity, action, impact, urgency, sort_order)
SELECT t.id, 'Critical alert opens an incident', 'critical', 'incident', 'high', 'high', 10
FROM tenants t;

INSERT INTO notification_rules (
  tenant_id, name, description, entity_type, trigger_key, recipient_type, title_template, body_template, sort_order
) VALUES
  ('a0000000-0000-0000-0000-000000000001', 'Incident assigned to assignee', 'Notify the assignee when an incident is assigned', 'incident', 'incident.assigned', 'assignee', 'Incident {incident_number} assigned', '{incident_title} has been assigned to you.', 10),
  ('a0000000-0000-0000-0000-000000000001', 'Incident assigned to caller', 'Notify the caller when an incident gets assigned', 'incident', 'incident.assigned', 'caller', 'Your incident {incident_number} is now assigned', 'An agent has started working on "{incident_title}".', 20),
  ('a0000000-0000-0000-0000-000000000001', 'Incident resolved to caller', 'Notify the caller when an incident is resolved', 'incident', 'incident.resolved', 'caller', 'Incident {incident_number} resolved', 'Your incident "{incident_title}" has been marked as resolved.', 10),
  ('a0000000-0000-0000-0000-000000000001', 'Request created to requester', 'Notify requester when a request is created', 'request', 'request.created', 'requester', 'Request {request_number} submitted', 'Your request "{request_title}" was submitted successfully.', 10),
  ('a0000000-0000-0000-0000-000000000001', 'Request approved to requester', 'Notify requester when a request is approved', 'request', 'request.approved', 'requester', 'Request {request_number} approved', 'Your request "{request_title}" has been approved.', 20),
  ('a0000000-0000-0000-0000-000000000001', 'Request rejected to requester', 'Notify requester when a request is rejected', 'request', 'request.rejected', 'requester', 'Request {request_number} rejected', 'Your request "{request_title}" was rejected.', 30),
  ('a0000000-0000-0000-0000-000000000001', 'Request fulfilled to requester', 'Notify requester when a request is fulfilled', 'request', 'request.fulfilled', 'requester', 'Request {request_number} fulfilled', 'Your request "{request_title}" has been fulfilled.', 40),
  ('a0000000-0000-0000-0000-000000000001', 'Change created to assignee', 'Notify assignee when a change is created', 'change', 'change.created', 'assignee', 'Change {change_number} created', '{change_title} has been assigned to you.', 10),
  ('a0000000-0000-0000-0000-000000000001', 'Change pending approval to group members', 'Notify assignment group when a change needs approval', 'change', 'change.pending_approval', 'assignment_group_members', 'Change {change_number} pending approval', '{change_title} is waiting for approval.', 20),
  ('a0000000-0000-0000-0000-000000000001', 'Change approved to requester', 'Notify requester when a change is approved', 'change', 'change.approved', 'requested_by', 'Change {change_number} approved', 'Your change "{change_title}" has been approved.', 30),
  ('a0000000-0000-0000-0000-000000000001', 'Problem assigned to assignee', 'Notify assignee when a problem is assigned', 'problem', 'problem.assigned', 'assignee', 'Problem {problem_number} assigned', '{problem_title} has been assigned to you.', 10),
  ('a0000000-0000-0000-0000-000000000001', 'Problem resolved to reporter', 'Notify reporter when a problem is resolved', 'problem', 'problem.resolved', 'reported_by', 'Problem {problem_number} resolved', '"{problem_title}" has been marked as resolved.', 20),
  ('a0000000-0000-0000-0000-000000000001', 'Knowledge submitted for review to group', 'Notify assignment group members when article is submitted', 'knowledge', 'knowledge.submitted_for_review', 'assignment_group_members', 'Article {knowledge_number} submitted for review', '{knowledge_title} is awaiting review.', 10),
  ('a0000000-0000-0000-0000-000000000001', 'Knowledge published to author', 'Notify author when article is published', 'knowledge', 'knowledge.published', 'author', 'Article {knowledge_number} published', 'Your article "{knowledge_title}" has been published.', 20),
  ('a0000000-0000-0000-0000-000000000001', 'Knowledge rejected to author', 'Notify author when article is rejected', 'knowledge', 'knowledge.rejected', 'author', 'Article {knowledge_number} rejected', 'Your article "{knowledge_title}" was rejected.', 30),
  ('a0000000-0000-0000-0000-000000000001', 'Major incident promotion pending', 'Notify MI managers when an incident is promoted and awaits acceptance', 'major_incident', 'major_incident.promotion_requested', 'role_major_incident_manager', 'Major incident {major_incident_number} pending acceptance', 'A promotion is waiting: {major_incident_number} — "{major_incident_title}". Accept it in Major incidents.', 10),
  ('a0000000-0000-0000-0000-000000000001', 'Major incident accepted', 'Notify fulfillers when a major incident is accepted', 'major_incident', 'major_incident.accepted', 'role_fulfiller', 'Major incident {major_incident_number} accepted', '{major_incident_number} — "{major_incident_title}" is now an active major incident.', 20),
  ('a0000000-0000-0000-0000-000000000001', 'Major incident resolve requested', 'Notify MI managers when resolve is requested', 'major_incident', 'major_incident.resolve_requested', 'role_major_incident_manager', '{major_incident_number}: resolve requested', '{major_incident_number} — "{major_incident_title}": resolve was requested (monitoring / closure).', 30),
  ('a0000000-0000-0000-0000-000000000001', 'Major incident stakeholder update', 'Notify MI managers on stakeholder update', 'major_incident', 'major_incident.stakeholder_update', 'role_major_incident_manager', '{major_incident_number}: stakeholder update', '{major_incident_number} — "{major_incident_title}": a new stakeholder update was posted.', 40),
  ('a0000000-0000-0000-0000-000000000001', 'Major incident opened', 'Notify MI managers when a major incident is opened directly', 'major_incident', 'major_incident.declared', 'role_major_incident_manager', 'Major incident {major_incident_number} opened', '{major_incident_number} — "{major_incident_title}" was declared as a major incident.', 50);

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'en', 'Incident {incident_number} assigned', '{incident_title} has been assigned to you.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'incident.assigned'
  AND nr.recipient_type = 'assignee'
UNION ALL
SELECT nr.tenant_id, nr.id, 'de', 'Incident {incident_number} zugewiesen', '{incident_title} wurde Ihnen zugewiesen.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'incident.assigned'
  AND nr.recipient_type = 'assignee'
UNION ALL
SELECT nr.tenant_id, nr.id, 'de-ch', 'Incident {incident_number} zugewiesen', '{incident_title} wurde Ihnen zugewiesen.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'incident.assigned'
  AND nr.recipient_type = 'assignee'
UNION ALL
SELECT nr.tenant_id, nr.id, 'fr', 'Incident {incident_number} assigné', '{incident_title} vous a été assigné.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'incident.assigned'
  AND nr.recipient_type = 'assignee'
UNION ALL
SELECT nr.tenant_id, nr.id, 'it', 'Incident {incident_number} assegnato', '{incident_title} ti è stato assegnato.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'incident.assigned'
  AND nr.recipient_type = 'assignee'
UNION ALL
SELECT nr.tenant_id, nr.id, 'en', 'Your incident {incident_number} is now assigned', 'An agent has started working on "{incident_title}".'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'incident.assigned'
  AND nr.recipient_type = 'caller'
UNION ALL
SELECT nr.tenant_id, nr.id, 'de', 'Ihr Incident {incident_number} ist jetzt zugewiesen', 'Ein Agent bearbeitet jetzt "{incident_title}".'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'incident.assigned'
  AND nr.recipient_type = 'caller'
UNION ALL
SELECT nr.tenant_id, nr.id, 'de-ch', 'Ihr Incident {incident_number} ist jetzt zugewiesen', 'Ein Agent bearbeitet jetzt "{incident_title}".'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'incident.assigned'
  AND nr.recipient_type = 'caller'
UNION ALL
SELECT nr.tenant_id, nr.id, 'fr', 'Votre incident {incident_number} est maintenant assigné', 'Un agent a commencé à traiter « {incident_title} ».'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'incident.assigned'
  AND nr.recipient_type = 'caller'
UNION ALL
SELECT nr.tenant_id, nr.id, 'it', 'Il tuo incident {incident_number} è ora assegnato', 'Un agente ha iniziato a lavorare su "{incident_title}".'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'incident.assigned'
  AND nr.recipient_type = 'caller'
UNION ALL
SELECT nr.tenant_id, nr.id, 'en', 'Incident {incident_number} resolved', 'Your incident "{incident_title}" has been marked as resolved.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'incident.resolved'
  AND nr.recipient_type = 'caller'
UNION ALL
SELECT nr.tenant_id, nr.id, 'de', 'Incident {incident_number} gelöst', 'Ihr Incident "{incident_title}" wurde als gelöst markiert.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'incident.resolved'
  AND nr.recipient_type = 'caller'
UNION ALL
SELECT nr.tenant_id, nr.id, 'de-ch', 'Incident {incident_number} gelöst', 'Ihr Incident "{incident_title}" wurde als gelöst markiert.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'incident.resolved'
  AND nr.recipient_type = 'caller'
UNION ALL
SELECT nr.tenant_id, nr.id, 'fr', 'Incident {incident_number} résolu', 'Votre incident « {incident_title} » a été marqué comme résolu.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'incident.resolved'
  AND nr.recipient_type = 'caller'
UNION ALL
SELECT nr.tenant_id, nr.id, 'it', 'Incident {incident_number} risolto', 'Il tuo incident "{incident_title}" è stato contrassegnato come risolto.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'incident.resolved'
  AND nr.recipient_type = 'caller'
UNION ALL
SELECT nr.tenant_id, nr.id, 'en', 'Request {request_number} submitted', 'Your request "{request_title}" was submitted successfully.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'request.created'
  AND nr.recipient_type = 'requester'
UNION ALL
SELECT nr.tenant_id, nr.id, 'de', 'Antrag {request_number} eingereicht', 'Ihr Antrag "{request_title}" wurde erfolgreich eingereicht.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'request.created'
  AND nr.recipient_type = 'requester'
UNION ALL
SELECT nr.tenant_id, nr.id, 'de-ch', 'Antrag {request_number} eingereicht', 'Ihr Antrag "{request_title}" wurde erfolgreich eingereicht.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'request.created'
  AND nr.recipient_type = 'requester'
UNION ALL
SELECT nr.tenant_id, nr.id, 'fr', 'Demande {request_number} soumise', 'Votre demande « {request_title} » a été soumise avec succès.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'request.created'
  AND nr.recipient_type = 'requester'
UNION ALL
SELECT nr.tenant_id, nr.id, 'it', 'Richiesta {request_number} inviata', 'La tua richiesta "{request_title}" è stata inviata correttamente.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'request.created'
  AND nr.recipient_type = 'requester'
UNION ALL
SELECT nr.tenant_id, nr.id, 'en', 'Request {request_number} approved', 'Your request "{request_title}" has been approved.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'request.approved'
  AND nr.recipient_type = 'requester'
UNION ALL
SELECT nr.tenant_id, nr.id, 'de', 'Antrag {request_number} genehmigt', 'Ihr Antrag "{request_title}" wurde genehmigt.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'request.approved'
  AND nr.recipient_type = 'requester'
UNION ALL
SELECT nr.tenant_id, nr.id, 'de-ch', 'Antrag {request_number} genehmigt', 'Ihr Antrag "{request_title}" wurde genehmigt.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'request.approved'
  AND nr.recipient_type = 'requester'
UNION ALL
SELECT nr.tenant_id, nr.id, 'fr', 'Demande {request_number} approuvée', 'Votre demande « {request_title} » a été approuvée.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'request.approved'
  AND nr.recipient_type = 'requester'
UNION ALL
SELECT nr.tenant_id, nr.id, 'it', 'Richiesta {request_number} approvata', 'La tua richiesta "{request_title}" è stata approvata.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'request.approved'
  AND nr.recipient_type = 'requester'
UNION ALL
SELECT nr.tenant_id, nr.id, 'en', 'Request {request_number} rejected', 'Your request "{request_title}" was rejected.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'request.rejected'
  AND nr.recipient_type = 'requester'
UNION ALL
SELECT nr.tenant_id, nr.id, 'de', 'Antrag {request_number} abgelehnt', 'Ihr Antrag "{request_title}" wurde abgelehnt.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'request.rejected'
  AND nr.recipient_type = 'requester'
UNION ALL
SELECT nr.tenant_id, nr.id, 'de-ch', 'Antrag {request_number} abgelehnt', 'Ihr Antrag "{request_title}" wurde abgelehnt.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'request.rejected'
  AND nr.recipient_type = 'requester'
UNION ALL
SELECT nr.tenant_id, nr.id, 'fr', 'Demande {request_number} refusée', 'Votre demande « {request_title} » a été refusée.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'request.rejected'
  AND nr.recipient_type = 'requester'
UNION ALL
SELECT nr.tenant_id, nr.id, 'it', 'Richiesta {request_number} rifiutata', 'La tua richiesta "{request_title}" è stata rifiutata.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'request.rejected'
  AND nr.recipient_type = 'requester'
UNION ALL
SELECT nr.tenant_id, nr.id, 'en', 'Request {request_number} fulfilled', 'Your request "{request_title}" has been fulfilled.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'request.fulfilled'
  AND nr.recipient_type = 'requester'
UNION ALL
SELECT nr.tenant_id, nr.id, 'de', 'Antrag {request_number} erfüllt', 'Ihr Antrag "{request_title}" wurde erfüllt.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'request.fulfilled'
  AND nr.recipient_type = 'requester'
UNION ALL
SELECT nr.tenant_id, nr.id, 'de-ch', 'Antrag {request_number} erfüllt', 'Ihr Antrag "{request_title}" wurde erfüllt.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'request.fulfilled'
  AND nr.recipient_type = 'requester'
UNION ALL
SELECT nr.tenant_id, nr.id, 'fr', 'Demande {request_number} réalisée', 'Votre demande « {request_title} » a été réalisée.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'request.fulfilled'
  AND nr.recipient_type = 'requester'
UNION ALL
SELECT nr.tenant_id, nr.id, 'it', 'Richiesta {request_number} evasa', 'La tua richiesta "{request_title}" è stata evasa.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'request.fulfilled'
  AND nr.recipient_type = 'requester'
UNION ALL
SELECT nr.tenant_id, nr.id, 'en', 'Change {change_number} created', '{change_title} has been assigned to you.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'change.created'
  AND nr.recipient_type = 'assignee'
UNION ALL
SELECT nr.tenant_id, nr.id, 'de', 'Change {change_number} erstellt', '{change_title} wurde Ihnen zugewiesen.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'change.created'
  AND nr.recipient_type = 'assignee'
UNION ALL
SELECT nr.tenant_id, nr.id, 'de-ch', 'Change {change_number} erstellt', '{change_title} wurde Ihnen zugewiesen.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'change.created'
  AND nr.recipient_type = 'assignee'
UNION ALL
SELECT nr.tenant_id, nr.id, 'fr', 'Changement {change_number} créé', '{change_title} vous a été assigné.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'change.created'
  AND nr.recipient_type = 'assignee'
UNION ALL
SELECT nr.tenant_id, nr.id, 'it', 'Change {change_number} creato', '{change_title} ti è stato assegnato.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'change.created'
  AND nr.recipient_type = 'assignee'
UNION ALL
SELECT nr.tenant_id, nr.id, 'en', 'Change {change_number} pending approval', '{change_title} is waiting for approval.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'change.pending_approval'
  AND nr.recipient_type = 'assignment_group_members'
UNION ALL
SELECT nr.tenant_id, nr.id, 'de', 'Change {change_number} wartet auf Genehmigung', '{change_title} wartet auf Genehmigung.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'change.pending_approval'
  AND nr.recipient_type = 'assignment_group_members'
UNION ALL
SELECT nr.tenant_id, nr.id, 'de-ch', 'Change {change_number} wartet auf Genehmigung', '{change_title} wartet auf Genehmigung.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'change.pending_approval'
  AND nr.recipient_type = 'assignment_group_members'
UNION ALL
SELECT nr.tenant_id, nr.id, 'fr', 'Changement {change_number} en attente d’approbation', '{change_title} attend une approbation.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'change.pending_approval'
  AND nr.recipient_type = 'assignment_group_members'
UNION ALL
SELECT nr.tenant_id, nr.id, 'it', 'Change {change_number} in attesa di approvazione', '{change_title} è in attesa di approvazione.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'change.pending_approval'
  AND nr.recipient_type = 'assignment_group_members'
UNION ALL
SELECT nr.tenant_id, nr.id, 'en', 'Change {change_number} approved', 'Your change "{change_title}" has been approved.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'change.approved'
  AND nr.recipient_type = 'requested_by'
UNION ALL
SELECT nr.tenant_id, nr.id, 'de', 'Change {change_number} genehmigt', 'Ihr Change "{change_title}" wurde genehmigt.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'change.approved'
  AND nr.recipient_type = 'requested_by'
UNION ALL
SELECT nr.tenant_id, nr.id, 'de-ch', 'Change {change_number} genehmigt', 'Ihr Change "{change_title}" wurde genehmigt.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'change.approved'
  AND nr.recipient_type = 'requested_by'
UNION ALL
SELECT nr.tenant_id, nr.id, 'fr', 'Changement {change_number} approuvé', 'Votre changement « {change_title} » a été approuvé.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'change.approved'
  AND nr.recipient_type = 'requested_by'
UNION ALL
SELECT nr.tenant_id, nr.id, 'it', 'Change {change_number} approvato', 'Il tuo change "{change_title}" è stato approvato.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'change.approved'
  AND nr.recipient_type = 'requested_by'
UNION ALL
SELECT nr.tenant_id, nr.id, 'en', 'Problem {problem_number} assigned', '{problem_title} has been assigned to you.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'problem.assigned'
  AND nr.recipient_type = 'assignee'
UNION ALL
SELECT nr.tenant_id, nr.id, 'de', 'Problem {problem_number} zugewiesen', '{problem_title} wurde Ihnen zugewiesen.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'problem.assigned'
  AND nr.recipient_type = 'assignee'
UNION ALL
SELECT nr.tenant_id, nr.id, 'de-ch', 'Problem {problem_number} zugewiesen', '{problem_title} wurde Ihnen zugewiesen.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'problem.assigned'
  AND nr.recipient_type = 'assignee'
UNION ALL
SELECT nr.tenant_id, nr.id, 'fr', 'Problème {problem_number} assigné', '{problem_title} vous a été assigné.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'problem.assigned'
  AND nr.recipient_type = 'assignee'
UNION ALL
SELECT nr.tenant_id, nr.id, 'it', 'Problem {problem_number} assegnato', '{problem_title} ti è stato assegnato.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'problem.assigned'
  AND nr.recipient_type = 'assignee'
UNION ALL
SELECT nr.tenant_id, nr.id, 'en', 'Problem {problem_number} resolved', '"{problem_title}" has been marked as resolved.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'problem.resolved'
  AND nr.recipient_type = 'reported_by'
UNION ALL
SELECT nr.tenant_id, nr.id, 'de', 'Problem {problem_number} gelöst', '"{problem_title}" wurde als gelöst markiert.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'problem.resolved'
  AND nr.recipient_type = 'reported_by'
UNION ALL
SELECT nr.tenant_id, nr.id, 'de-ch', 'Problem {problem_number} gelöst', '"{problem_title}" wurde als gelöst markiert.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'problem.resolved'
  AND nr.recipient_type = 'reported_by'
UNION ALL
SELECT nr.tenant_id, nr.id, 'fr', 'Problème {problem_number} résolu', '« {problem_title} » a été marqué comme résolu.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'problem.resolved'
  AND nr.recipient_type = 'reported_by'
UNION ALL
SELECT nr.tenant_id, nr.id, 'it', 'Problem {problem_number} risolto', '"{problem_title}" è stato contrassegnato come risolto.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'problem.resolved'
  AND nr.recipient_type = 'reported_by'
UNION ALL
SELECT nr.tenant_id, nr.id, 'en', 'Article {knowledge_number} submitted for review', '{knowledge_title} is awaiting review.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'knowledge.submitted_for_review'
  AND nr.recipient_type = 'assignment_group_members'
UNION ALL
SELECT nr.tenant_id, nr.id, 'de', 'Artikel {knowledge_number} zur Prüfung eingereicht', '{knowledge_title} wartet auf Prüfung.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'knowledge.submitted_for_review'
  AND nr.recipient_type = 'assignment_group_members'
UNION ALL
SELECT nr.tenant_id, nr.id, 'de-ch', 'Artikel {knowledge_number} zur Prüfung eingereicht', '{knowledge_title} wartet auf Prüfung.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'knowledge.submitted_for_review'
  AND nr.recipient_type = 'assignment_group_members'
UNION ALL
SELECT nr.tenant_id, nr.id, 'fr', 'Article {knowledge_number} soumis pour relecture', '{knowledge_title} attend une relecture.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'knowledge.submitted_for_review'
  AND nr.recipient_type = 'assignment_group_members'
UNION ALL
SELECT nr.tenant_id, nr.id, 'it', 'Articolo {knowledge_number} inviato in revisione', '{knowledge_title} è in attesa di revisione.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'knowledge.submitted_for_review'
  AND nr.recipient_type = 'assignment_group_members'
UNION ALL
SELECT nr.tenant_id, nr.id, 'en', 'Article {knowledge_number} published', 'Your article "{knowledge_title}" has been published.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'knowledge.published'
  AND nr.recipient_type = 'author'
UNION ALL
SELECT nr.tenant_id, nr.id, 'de', 'Artikel {knowledge_number} veröffentlicht', 'Ihr Artikel "{knowledge_title}" wurde veröffentlicht.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'knowledge.published'
  AND nr.recipient_type = 'author'
UNION ALL
SELECT nr.tenant_id, nr.id, 'de-ch', 'Artikel {knowledge_number} veröffentlicht', 'Ihr Artikel "{knowledge_title}" wurde veröffentlicht.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'knowledge.published'
  AND nr.recipient_type = 'author'
UNION ALL
SELECT nr.tenant_id, nr.id, 'fr', 'Article {knowledge_number} publié', 'Votre article « {knowledge_title} » a été publié.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'knowledge.published'
  AND nr.recipient_type = 'author'
UNION ALL
SELECT nr.tenant_id, nr.id, 'it', 'Articolo {knowledge_number} pubblicato', 'Il tuo articolo "{knowledge_title}" è stato pubblicato.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'knowledge.published'
  AND nr.recipient_type = 'author'
UNION ALL
SELECT nr.tenant_id, nr.id, 'en', 'Article {knowledge_number} rejected', 'Your article "{knowledge_title}" was rejected.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'knowledge.rejected'
  AND nr.recipient_type = 'author'
UNION ALL
SELECT nr.tenant_id, nr.id, 'de', 'Artikel {knowledge_number} abgelehnt', 'Ihr Artikel "{knowledge_title}" wurde abgelehnt.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'knowledge.rejected'
  AND nr.recipient_type = 'author'
UNION ALL
SELECT nr.tenant_id, nr.id, 'de-ch', 'Artikel {knowledge_number} abgelehnt', 'Ihr Artikel "{knowledge_title}" wurde abgelehnt.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'knowledge.rejected'
  AND nr.recipient_type = 'author'
UNION ALL
SELECT nr.tenant_id, nr.id, 'fr', 'Article {knowledge_number} refusé', 'Votre article « {knowledge_title} » a été refusé.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'knowledge.rejected'
  AND nr.recipient_type = 'author'
UNION ALL
SELECT nr.tenant_id, nr.id, 'it', 'Articolo {knowledge_number} rifiutato', 'Il tuo articolo "{knowledge_title}" è stato rifiutato.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'knowledge.rejected'
  AND nr.recipient_type = 'author'
UNION ALL
SELECT nr.tenant_id, nr.id, 'en', 'Major incident {major_incident_number} pending acceptance', 'A promotion is waiting: {major_incident_number} — "{major_incident_title}". Accept it in Major incidents.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'major_incident.promotion_requested'
  AND nr.recipient_type = 'role_major_incident_manager'
UNION ALL
SELECT nr.tenant_id, nr.id, 'de', 'Major Incident {major_incident_number} wartet auf Annahme', 'Eine Hochstufung wartet: {major_incident_number} — "{major_incident_title}". Bitte in Major Incidents annehmen.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'major_incident.promotion_requested'
  AND nr.recipient_type = 'role_major_incident_manager'
UNION ALL
SELECT nr.tenant_id, nr.id, 'de-ch', 'Major Incident {major_incident_number} wartet auf Annahme', 'Eine Hochstufung wartet: {major_incident_number} — "{major_incident_title}". Bitte in Major Incidents annehmen.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'major_incident.promotion_requested'
  AND nr.recipient_type = 'role_major_incident_manager'
UNION ALL
SELECT nr.tenant_id, nr.id, 'fr', 'Incident majeur {major_incident_number} en attente d’acceptation', 'Une promotion est en attente : {major_incident_number} — « {major_incident_title} ». Acceptez-la dans Incidents majeurs.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'major_incident.promotion_requested'
  AND nr.recipient_type = 'role_major_incident_manager'
UNION ALL
SELECT nr.tenant_id, nr.id, 'it', 'Major incident {major_incident_number} in attesa di accettazione', 'Una promozione è in attesa: {major_incident_number} — "{major_incident_title}". Accettala in Major incident.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'major_incident.promotion_requested'
  AND nr.recipient_type = 'role_major_incident_manager'
UNION ALL
SELECT nr.tenant_id, nr.id, 'en', 'Major incident {major_incident_number} accepted', '{major_incident_number} — "{major_incident_title}" is now an active major incident.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'major_incident.accepted'
  AND nr.recipient_type = 'role_fulfiller'
UNION ALL
SELECT nr.tenant_id, nr.id, 'de', 'Major Incident {major_incident_number} angenommen', '{major_incident_number} — "{major_incident_title}" ist jetzt ein aktiver Major Incident.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'major_incident.accepted'
  AND nr.recipient_type = 'role_fulfiller'
UNION ALL
SELECT nr.tenant_id, nr.id, 'de-ch', 'Major Incident {major_incident_number} angenommen', '{major_incident_number} — "{major_incident_title}" ist jetzt ein aktiver Major Incident.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'major_incident.accepted'
  AND nr.recipient_type = 'role_fulfiller'
UNION ALL
SELECT nr.tenant_id, nr.id, 'fr', 'Incident majeur {major_incident_number} accepté', '{major_incident_number} — « {major_incident_title} » est maintenant un incident majeur actif.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'major_incident.accepted'
  AND nr.recipient_type = 'role_fulfiller'
UNION ALL
SELECT nr.tenant_id, nr.id, 'it', 'Major incident {major_incident_number} accettato', '{major_incident_number} — "{major_incident_title}" è ora un major incident attivo.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'major_incident.accepted'
  AND nr.recipient_type = 'role_fulfiller'
UNION ALL
SELECT nr.tenant_id, nr.id, 'en', '{major_incident_number}: resolve requested', '{major_incident_number} — "{major_incident_title}": resolve was requested (monitoring / closure).'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'major_incident.resolve_requested'
  AND nr.recipient_type = 'role_major_incident_manager'
UNION ALL
SELECT nr.tenant_id, nr.id, 'de', '{major_incident_number}: Lösung angefordert', '{major_incident_number} — "{major_incident_title}": Lösung wurde angefordert (Überwachung / Abschluss).'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'major_incident.resolve_requested'
  AND nr.recipient_type = 'role_major_incident_manager'
UNION ALL
SELECT nr.tenant_id, nr.id, 'de-ch', '{major_incident_number}: Lösung angefordert', '{major_incident_number} — "{major_incident_title}": Lösung wurde angefordert (Überwachung / Abschluss).'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'major_incident.resolve_requested'
  AND nr.recipient_type = 'role_major_incident_manager'
UNION ALL
SELECT nr.tenant_id, nr.id, 'fr', '{major_incident_number} : résolution demandée', '{major_incident_number} — « {major_incident_title} » : la résolution a été demandée (suivi / clôture).'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'major_incident.resolve_requested'
  AND nr.recipient_type = 'role_major_incident_manager'
UNION ALL
SELECT nr.tenant_id, nr.id, 'it', '{major_incident_number}: risoluzione richiesta', '{major_incident_number} — "{major_incident_title}": è stata richiesta la risoluzione (monitoraggio / chiusura).'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'major_incident.resolve_requested'
  AND nr.recipient_type = 'role_major_incident_manager'
UNION ALL
SELECT nr.tenant_id, nr.id, 'en', '{major_incident_number}: stakeholder update', '{major_incident_number} — "{major_incident_title}": a new stakeholder update was posted.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'major_incident.stakeholder_update'
  AND nr.recipient_type = 'role_major_incident_manager'
UNION ALL
SELECT nr.tenant_id, nr.id, 'de', '{major_incident_number}: Stakeholder-Update', '{major_incident_number} — "{major_incident_title}": ein neues Stakeholder-Update wurde veröffentlicht.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'major_incident.stakeholder_update'
  AND nr.recipient_type = 'role_major_incident_manager'
UNION ALL
SELECT nr.tenant_id, nr.id, 'de-ch', '{major_incident_number}: Stakeholder-Update', '{major_incident_number} — "{major_incident_title}": ein neues Stakeholder-Update wurde veröffentlicht.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'major_incident.stakeholder_update'
  AND nr.recipient_type = 'role_major_incident_manager'
UNION ALL
SELECT nr.tenant_id, nr.id, 'fr', '{major_incident_number} : mise à jour des parties prenantes', '{major_incident_number} — « {major_incident_title} » : une nouvelle mise à jour a été publiée.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'major_incident.stakeholder_update'
  AND nr.recipient_type = 'role_major_incident_manager'
UNION ALL
SELECT nr.tenant_id, nr.id, 'it', '{major_incident_number}: aggiornamento stakeholder', '{major_incident_number} — "{major_incident_title}": è stato pubblicato un nuovo aggiornamento per gli stakeholder.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'major_incident.stakeholder_update'
  AND nr.recipient_type = 'role_major_incident_manager'
UNION ALL
SELECT nr.tenant_id, nr.id, 'en', 'Major incident {major_incident_number} opened', '{major_incident_number} — "{major_incident_title}" was declared as a major incident.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'major_incident.declared'
  AND nr.recipient_type = 'role_major_incident_manager'
UNION ALL
SELECT nr.tenant_id, nr.id, 'de', 'Major Incident {major_incident_number} eröffnet', '{major_incident_number} — "{major_incident_title}" wurde als Major Incident deklariert.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'major_incident.declared'
  AND nr.recipient_type = 'role_major_incident_manager'
UNION ALL
SELECT nr.tenant_id, nr.id, 'de-ch', 'Major Incident {major_incident_number} eröffnet', '{major_incident_number} — "{major_incident_title}" wurde als Major Incident deklariert.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'major_incident.declared'
  AND nr.recipient_type = 'role_major_incident_manager'
UNION ALL
SELECT nr.tenant_id, nr.id, 'fr', 'Incident majeur {major_incident_number} ouvert', '{major_incident_number} — « {major_incident_title} » a été déclaré comme incident majeur.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'major_incident.declared'
  AND nr.recipient_type = 'role_major_incident_manager'
UNION ALL
SELECT nr.tenant_id, nr.id, 'it', 'Major incident {major_incident_number} aperto', '{major_incident_number} — "{major_incident_title}" è stato dichiarato major incident.'
FROM notification_rules nr
WHERE nr.tenant_id = 'a0000000-0000-0000-0000-000000000001'
  AND nr.trigger_key = 'major_incident.declared'
  AND nr.recipient_type = 'role_major_incident_manager'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_email_footers (tenant_id, name, is_default, is_active)
SELECT t.id, 'IT Service Desk', true, true
FROM tenants t
WHERE NOT EXISTS (
  SELECT 1 FROM notification_email_footers f WHERE f.tenant_id = t.id
);

INSERT INTO notification_email_footer_templates (tenant_id, footer_id, locale, body_text, body_html)
SELECT f.tenant_id, f.id, v.locale, v.body_text, v.body_html
FROM notification_email_footers f
JOIN (
  VALUES
    ('en', 'IT Service Desk' || E'\n' || 'This is an automated notification from Nova Suite.', '<p>IT Service Desk<br>This is an automated notification from Nova Suite.</p>'),
    ('de', 'IT Service Desk' || E'\n' || 'Dies ist eine automatische Benachrichtigung von Nova Suite.', '<p>IT Service Desk<br>Dies ist eine automatische Benachrichtigung von Nova Suite.</p>'),
    ('de-ch', 'IT Service Desk' || E'\n' || 'Dies ist eine automatische Benachrichtigung von Nova Suite.', '<p>IT Service Desk<br>Dies ist eine automatische Benachrichtigung von Nova Suite.</p>'),
    ('fr', 'Centre de services IT' || E'\n' || 'Ceci est une notification automatique de Nova Suite.', '<p>Centre de services IT<br>Ceci est une notification automatique de Nova Suite.</p>'),
    ('it', 'IT Service Desk' || E'\n' || 'Questa è una notifica automatica di Nova Suite.', '<p>IT Service Desk<br>Questa è una notifica automatica di Nova Suite.</p>')
) AS v(locale, body_text, body_html) ON true
WHERE f.name = 'IT Service Desk';

-- WORKFLOW BUILDER DEFINITIONS
CREATE TABLE workflow_definitions (
  id                   uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id            uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name                 text        NOT NULL,
  workflow_type        text        NOT NULL,
  draft_definition     jsonb       NOT NULL DEFAULT '{}'::jsonb,
  published_definition jsonb,
  version              integer     NOT NULL DEFAULT 0,
  is_active            boolean     NOT NULL DEFAULT true,
  draft_updated_at     timestamptz NOT NULL DEFAULT now(),
  published_at         timestamptz,
  published_by         uuid        REFERENCES users(id) ON DELETE SET NULL,
  created_by           uuid        REFERENCES users(id) ON DELETE SET NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, workflow_type, name)
);
CREATE INDEX idx_workflow_definitions_tenant
  ON workflow_definitions(tenant_id, workflow_type, is_active, updated_at DESC);
CREATE INDEX idx_workflow_definitions_draft_gin ON workflow_definitions USING gin (draft_definition);
CREATE INDEX idx_workflow_definitions_published_gin ON workflow_definitions USING gin (published_definition);
CREATE TRIGGER trg_workflow_definitions_updated_at
  BEFORE UPDATE ON workflow_definitions
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ACTIVE-STATE SYNC HELPERS FOR REPORTING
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

CREATE OR REPLACE FUNCTION deactivate_previous_knowledge_version()
RETURNS trigger AS $$
BEGIN
  IF NEW.previous_version_id IS NOT NULL THEN
    UPDATE knowledge_articles
    SET is_active = false
    WHERE tenant_id = NEW.tenant_id
      AND id = NEW.previous_version_id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_changes_is_active_sync
  BEFORE INSERT OR UPDATE OF status ON changes
  FOR EACH ROW EXECUTE FUNCTION sync_is_active_from_status();

CREATE TRIGGER trg_incidents_is_active_sync
  BEFORE INSERT OR UPDATE OF status ON incidents
  FOR EACH ROW EXECUTE FUNCTION sync_is_active_from_status();

CREATE TRIGGER trg_ci_is_active_sync
  BEFORE INSERT OR UPDATE OF status ON configuration_items
  FOR EACH ROW EXECUTE FUNCTION sync_is_active_from_status();

CREATE TRIGGER trg_knowledge_is_active_sync
  BEFORE INSERT OR UPDATE OF status ON knowledge_articles
  FOR EACH ROW EXECUTE FUNCTION sync_is_active_from_status();

CREATE TRIGGER trg_problem_tasks_is_active_sync
  BEFORE INSERT OR UPDATE OF status ON problem_tasks
  FOR EACH ROW EXECUTE FUNCTION sync_is_active_from_status();

CREATE TRIGGER trg_problems_is_active_sync
  BEFORE INSERT OR UPDATE OF status ON problems
  FOR EACH ROW EXECUTE FUNCTION sync_is_active_from_status();

CREATE TRIGGER trg_request_tasks_is_active_sync
  BEFORE INSERT OR UPDATE OF status ON request_tasks
  FOR EACH ROW EXECUTE FUNCTION sync_is_active_from_status();

CREATE TRIGGER trg_requests_is_active_sync
  BEFORE INSERT OR UPDATE OF status ON requests
  FOR EACH ROW EXECUTE FUNCTION sync_is_active_from_status();

CREATE TRIGGER trg_knowledge_prev_version_inactive
  BEFORE INSERT ON knowledge_articles
  FOR EACH ROW EXECUTE FUNCTION deactivate_previous_knowledge_version();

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

CREATE TRIGGER trg_knowledge_categories_default_base
  BEFORE INSERT ON knowledge_categories
  FOR EACH ROW EXECUTE FUNCTION assign_default_knowledge_base();

CREATE TRIGGER trg_knowledge_articles_default_base
  BEFORE INSERT ON knowledge_articles
  FOR EACH ROW EXECUTE FUNCTION assign_default_knowledge_base();

CREATE TRIGGER trg_knowledge_bases_updated_at
  BEFORE UPDATE ON knowledge_bases
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER trg_knowledge_gaps_updated_at
  BEFORE UPDATE ON knowledge_gaps
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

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

-- Backfill active flags for deterministic reporting
UPDATE changes SET is_active = (status::text <> 'closed');
UPDATE incidents SET is_active = (status::text <> 'closed');
UPDATE configuration_items SET is_active = (status::text <> 'retired');
UPDATE knowledge_articles SET is_active = (status::text NOT IN ('retired', 'outdated'));
UPDATE problem_tasks SET is_active = (status::text <> 'completed');
UPDATE problems SET is_active = (status::text NOT IN ('resolved', 'closed', 'cancelled'));
UPDATE request_tasks SET is_active = (status::text <> 'completed');
UPDATE requests SET is_active = (status::text NOT IN ('fulfilled', 'cancelled'));

-- Reliability & Query Performance Indexes
CREATE INDEX IF NOT EXISTS idx_incidents_tenant_caller ON incidents(tenant_id, caller_id);
CREATE INDEX IF NOT EXISTS idx_incidents_tenant_created ON incidents(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_incidents_number_trgm ON incidents USING gin (number gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_incidents_title_trgm ON incidents USING gin (title gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_incidents_description_trgm ON incidents USING gin (description gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_incidents_ola_resolution
  ON incidents(tenant_id, ola_resolution_due_at)
  WHERE ola_resolution_due_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_requests_tenant_requested_for ON requests(tenant_id, requested_for);
CREATE INDEX IF NOT EXISTS idx_requests_tenant_created ON requests(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_request_tasks_tenant_assigned_status ON request_tasks(tenant_id, assigned_to, status);
CREATE INDEX IF NOT EXISTS idx_request_tasks_tenant_group_status ON request_tasks(tenant_id, assigned_group_id, status);
CREATE INDEX IF NOT EXISTS idx_ci_tenant_managed_by ON configuration_items(tenant_id, managed_by);
CREATE INDEX IF NOT EXISTS idx_ci_name_trgm ON configuration_items USING gin (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_ci_display_name_trgm ON configuration_items USING gin (display_name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_assets_tenant_owner ON assets(tenant_id, owner_user_id);
CREATE INDEX IF NOT EXISTS idx_assets_tenant_linked_ci ON assets(tenant_id, linked_ci_id);
CREATE INDEX IF NOT EXISTS idx_audit_events_tenant_actor_created ON audit_events(tenant_id, actor_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_events_tenant_entity ON audit_events(tenant_id, entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_service_items_name_trgm ON service_items USING gin (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_service_items_short_desc_trgm ON service_items USING gin (short_description gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_service_categories_name_trgm ON service_categories USING gin (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_service_category_translations_name_trgm
  ON service_category_translations USING gin (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_service_item_translations_name_trgm
  ON service_item_translations USING gin (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_service_item_translations_short_desc_trgm
  ON service_item_translations USING gin (short_description gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_workflow_start_jobs_dispatch_ready
  ON workflow_start_jobs(status, next_attempt_at)
  WHERE status IN ('pending', 'processing');

CREATE TABLE tenant_provider_settings (
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('oidc', 'smtp', 'ai', 'ldap')),
  config      jsonb NOT NULL DEFAULT '{}',
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, kind)
);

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

-- ============================================================
-- INCIDENT MANAGEMENT GAPS (v00.01.53)
-- ============================================================
ALTER TABLE incidents
  ADD CONSTRAINT incidents_caused_by_change_id_fkey
  FOREIGN KEY (caused_by_change_id) REFERENCES changes(id) ON DELETE SET NULL;
ALTER TABLE incidents
  ADD CONSTRAINT incidents_related_change_id_fkey
  FOREIGN KEY (related_change_id) REFERENCES changes(id) ON DELETE SET NULL;
ALTER TABLE incidents
  ADD CONSTRAINT incidents_knowledge_article_id_fkey
  FOREIGN KEY (knowledge_article_id) REFERENCES knowledge_articles(id) ON DELETE SET NULL;

CREATE TABLE incident_watchers (
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  incident_id uuid NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  list_type   text NOT NULL CHECK (list_type IN ('watch', 'work_notes')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (incident_id, user_id, list_type)
);
CREATE INDEX idx_incident_watchers_user ON incident_watchers(tenant_id, user_id);

CREATE TABLE incident_affected_cis (
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  incident_id uuid NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  ci_id       uuid NOT NULL REFERENCES configuration_items(id) ON DELETE CASCADE,
  role        text NOT NULL DEFAULT 'affected' CHECK (role IN ('affected', 'impacted')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (incident_id, ci_id, role)
);

CREATE SEQUENCE incident_task_number_seq START 1000;

CREATE TABLE incident_tasks (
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
CREATE INDEX idx_incident_tasks_incident ON incident_tasks(tenant_id, incident_id, status);

CREATE TABLE incident_templates (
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

ALTER TABLE service_items
  ADD CONSTRAINT service_items_incident_template_id_fkey
  FOREIGN KEY (incident_template_id) REFERENCES incident_templates(id) ON DELETE SET NULL;

CREATE TABLE incident_assignment_rules (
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
CREATE INDEX idx_incident_assignment_rules_tenant ON incident_assignment_rules(tenant_id, is_active, sort_order);

CREATE TABLE incident_settings (
  tenant_id              uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  strike_count           integer NOT NULL DEFAULT 3 CHECK (strike_count BETWEEN 0 AND 20),
  strike_wait_days       integer NOT NULL DEFAULT 1 CHECK (strike_wait_days BETWEEN 1 AND 30),
  inactivity_hours       integer NOT NULL DEFAULT 48 CHECK (inactivity_hours BETWEEN 0 AND 720),
  auto_close_days        integer NOT NULL DEFAULT 7 CHECK (auto_close_days BETWEEN 0 AND 365),
  updated_at             timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE major_incident_trigger_rules (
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

CREATE TABLE major_incident_comm_plans (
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

CREATE TABLE major_incident_comm_tasks (
  id                   uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id            uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  plan_id              uuid NOT NULL REFERENCES major_incident_comm_plans(id) ON DELETE CASCADE,
  title                text NOT NULL,
  status               text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'cancelled')),
  due_at               timestamptz,
  sent_at              timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now()
);

-- Service health alert mapping. SECURITY DEFINER so fulfillers can count
-- firing alerts without reading the alert table.
CREATE OR REPLACE FUNCTION service_health_alert_links()
RETURNS TABLE (
  service_id uuid,
  alert_id uuid,
  number text,
  title text,
  severity text,
  configuration_item_id uuid,
  ci_name text,
  incident_id uuid,
  incident_number text,
  company_id uuid
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH RECURSIVE tenant AS (
    SELECT NULLIF(current_tenant_id(), '00000000-0000-0000-0000-000000000000'::uuid) AS id
  ),
  mapped_roots AS (
    SELECT s.id AS service_id, s.cmdb_ci_id AS ci_id
      FROM services s
      JOIN tenant t ON s.tenant_id = t.id
     WHERE s.cmdb_ci_id IS NOT NULL
  ),
  mapped_tree AS (
    SELECT service_id, ci_id, 0 AS depth
      FROM mapped_roots
    UNION
    SELECT mt.service_id, nxt.ci_id, mt.depth + 1
      FROM mapped_tree mt
      JOIN LATERAL (
        SELECT r.target_ci_id AS ci_id
          FROM ci_relationships r
         WHERE r.source_ci_id = mt.ci_id
           AND r.relationship_type IN ('depends_on', 'runs_on', 'part_of', 'used_by')
        UNION
        SELECT r.source_ci_id
          FROM ci_relationships r
         WHERE r.target_ci_id = mt.ci_id
           AND r.relationship_type IN ('part_of', 'used_by')
      ) nxt ON true
     WHERE mt.depth < 8
  ),
  service_cis AS (
    SELECT DISTINCT i.service_id, i.configuration_item_id AS ci_id, i.company_id
      FROM incidents i
      JOIN tenant t ON i.tenant_id = t.id
     WHERE i.service_id IS NOT NULL
       AND i.configuration_item_id IS NOT NULL
       AND i.updated_at >= now() - interval '30 days'
    UNION
    SELECT DISTINCT i.service_id, ac.ci_id, i.company_id
      FROM incident_affected_cis ac
      JOIN incidents i ON i.id = ac.incident_id
      JOIN tenant t ON i.tenant_id = t.id
     WHERE i.service_id IS NOT NULL
       AND i.updated_at >= now() - interval '30 days'
    UNION
    SELECT DISTINCT c.service_id, cc.ci_id, NULL::uuid AS company_id
      FROM changes c
      JOIN change_cis cc ON cc.change_id = c.id AND cc.tenant_id = c.tenant_id
      JOIN tenant t ON c.tenant_id = t.id
     WHERE c.service_id IS NOT NULL
       AND c.status::text NOT IN ('cancelled', 'rejected')
    UNION
    SELECT DISTINCT mt.service_id, mt.ci_id, NULL::uuid AS company_id
      FROM mapped_tree mt
  ),
  mapped AS (
    SELECT li.service_id,
           al.id AS alert_id,
           al.number,
           al.title,
           al.severity,
           al.configuration_item_id,
           ci.name AS ci_name,
           al.incident_id,
           li.number AS incident_number,
           li.company_id
      FROM alerts al
      JOIN tenant t ON al.tenant_id = t.id
      JOIN incidents li ON li.id = al.incident_id AND li.tenant_id = al.tenant_id
      LEFT JOIN configuration_items ci ON ci.id = al.configuration_item_id
     WHERE al.status = 'firing'
       AND li.service_id IS NOT NULL
    UNION
    SELECT sc.service_id,
           al.id,
           al.number,
           al.title,
           al.severity,
           al.configuration_item_id,
           ci.name,
           al.incident_id,
           li.number,
           COALESCE(li.company_id, sc.company_id)
      FROM alerts al
      JOIN tenant t ON al.tenant_id = t.id
      JOIN service_cis sc ON sc.ci_id = al.configuration_item_id
      LEFT JOIN incidents li ON li.id = al.incident_id AND li.tenant_id = al.tenant_id
      LEFT JOIN configuration_items ci ON ci.id = al.configuration_item_id
     WHERE al.status = 'firing'
  )
  SELECT DISTINCT ON (mapped.service_id, mapped.alert_id)
         mapped.service_id,
         mapped.alert_id,
         mapped.number,
         mapped.title,
         mapped.severity,
         mapped.configuration_item_id,
         mapped.ci_name,
         mapped.incident_id,
         mapped.incident_number,
         mapped.company_id
    FROM mapped
   WHERE mapped.service_id IS NOT NULL
   ORDER BY mapped.service_id, mapped.alert_id, mapped.company_id NULLS LAST;
$$;

REVOKE ALL ON FUNCTION service_health_alert_links() FROM PUBLIC;

UPDATE services
   SET assignment_group_id = CASE name
     WHEN 'Email Service' THEN 'a5000000-0000-0000-0000-000000000001'::uuid
     WHEN 'VPN' THEN 'a5000000-0000-0000-0000-000000000002'::uuid
     WHEN 'SAP ERP' THEN 'a5000000-0000-0000-0000-000000000003'::uuid
     WHEN 'Corporate Network' THEN 'a5000000-0000-0000-0000-000000000002'::uuid
     WHEN 'File Storage' THEN 'a5000000-0000-0000-0000-000000000004'::uuid
     ELSE assignment_group_id
   END
 WHERE tenant_id = 'a0000000-0000-0000-0000-000000000001'
   AND assignment_group_id IS NULL;

INSERT INTO incidents (
  id, tenant_id, number, title, description, status, impact, urgency, priority,
  assigned_to, assignment_group_id, caller_id, service_id, configuration_item_id,
  company_id, opened_via, sla_due_at, sla_breached
) VALUES
  ('f1000000-0000-0000-0000-000000000001',
   'a0000000-0000-0000-0000-000000000001',
   'INC0000901',
   'Mailbox delivery delayed',
   'Users cannot send or receive mail. The production web tier is returning errors.',
   'in_progress', 'high', 'high', 1,
   'b0000000-0000-0000-0000-000000000002',
   'a5000000-0000-0000-0000-000000000001',
   'b0000000-0000-0000-0000-000000000003',
   'a6000000-0000-0000-0000-000000000001',
   'f0000000-0000-0000-0000-000000000001',
   'a4000000-0000-0000-0000-000000000001',
   'monitoring',
   now() - interval '20 minutes',
   true),
  ('f1000000-0000-0000-0000-000000000002',
   'a0000000-0000-0000-0000-000000000001',
   'INC0000902',
   'VPN disconnects for remote staff',
   'Remote users drop off the VPN every few minutes.',
   'assigned', 'medium', 'medium', 3,
   'b0000000-0000-0000-0000-000000000005',
   'a5000000-0000-0000-0000-000000000002',
   'b0000000-0000-0000-0000-000000000009',
   'a6000000-0000-0000-0000-000000000002',
   'f0000000-0000-0000-0000-000000000005',
   'a4000000-0000-0000-0000-000000000001',
   'phone',
   now() + interval '6 hours',
   false),
  ('f1000000-0000-0000-0000-000000000003',
   'a0000000-0000-0000-0000-000000000001',
   'INC0000903',
   'SAP login latency',
   'Finance users report slow SAP logins. Resolution clock has breached.',
   'in_progress', 'medium', 'high', 3,
   'b0000000-0000-0000-0000-000000000007',
   'a5000000-0000-0000-0000-000000000003',
   'b0000000-0000-0000-0000-000000000010',
   'a6000000-0000-0000-0000-000000000003',
   'f0000000-0000-0000-0000-000000000003',
   'a4000000-0000-0000-0000-000000000001',
   'ess',
   now() - interval '2 hours',
   true);

-- INC0000901 is primarily on web-prod-01 and also impacts Nova API.
INSERT INTO incident_affected_cis (tenant_id, incident_id, ci_id, role) VALUES
  ('a0000000-0000-0000-0000-000000000001',
   'f1000000-0000-0000-0000-000000000001',
   'f0000000-0000-0000-0000-000000000001',
   'affected'),
  ('a0000000-0000-0000-0000-000000000001',
   'f1000000-0000-0000-0000-000000000001',
   'f0000000-0000-0000-0000-000000000004',
   'impacted');

INSERT INTO alerts (
  id, tenant_id, number, source, fingerprint, status, severity, title,
  configuration_item_id, incident_id, event_count, first_seen_at, last_seen_at
) VALUES
  ('f2000000-0000-0000-0000-000000000001',
   'a0000000-0000-0000-0000-000000000001',
   'ALT0000901', 'alertmanager', 'web-prod-01-http', 'firing', 'critical',
   'HTTP 5xx on web-prod-01',
   'f0000000-0000-0000-0000-000000000001',
   'f1000000-0000-0000-0000-000000000001',
   3, now() - interval '40 minutes', now() - interval '2 minutes'),
  ('f2000000-0000-0000-0000-000000000002',
   'a0000000-0000-0000-0000-000000000001',
   'ALT0000902', 'zabbix', 'db-prod-01-latency', 'firing', 'warning',
   'Database latency high on db-prod-01',
   'f0000000-0000-0000-0000-000000000003',
   'f1000000-0000-0000-0000-000000000003',
   3, now() - interval '40 minutes', now() - interval '2 minutes');

UPDATE changes
   SET service_id = 'a6000000-0000-0000-0000-000000000003'
 WHERE id = 'ac000000-0000-0000-0000-000000000001'
   AND service_id IS NULL;

INSERT INTO changes (
  id, tenant_id, number, change_type_id, category, title, description, reason_for_change,
  stage, status, risk_level, impact, impact_description,
  implementation_plan, backout_plan, test_plan,
  requested_by, assigned_to, assignment_group_id, service_id,
  scheduled_start, scheduled_end, downtime_required, maintenance_window,
  priority, business_justification
) VALUES (
  'f4000000-0000-0000-0000-000000000001',
  'a0000000-0000-0000-0000-000000000001',
  'CHG0000901',
  'a9000000-0000-0000-0000-000000000002',
  'infrastructure',
  'SAP database index rebuild',
  'Rebuild indexes on db-prod-01 during the SAP maintenance window.',
  'SAP login latency is tied to index bloat on the production database.',
  'implementation',
  'scheduled',
  'medium',
  'medium',
  'Brief SAP slowdown while indexes rebuild.',
  'Rebuild indexes and validate SAP login time.',
  'Restore the previous indexes from the pre-change snapshot.',
  'Time a SAP login and confirm latency is back within target.',
  'b0000000-0000-0000-0000-000000000002',
  'b0000000-0000-0000-0000-000000000002',
  'a5000000-0000-0000-0000-000000000003',
  'a6000000-0000-0000-0000-000000000003',
  now() - interval '30 minutes',
  now() + interval '90 minutes',
  false,
  'after_hours',
  'medium',
  'Clear the SAP login latency before the finance close.'
);

INSERT INTO change_cis (tenant_id, change_id, ci_id) VALUES
  ('a0000000-0000-0000-0000-000000000001',
   'ac000000-0000-0000-0000-000000000001',
   'f0000000-0000-0000-0000-000000000003'),
  ('a0000000-0000-0000-0000-000000000001',
   'f4000000-0000-0000-0000-000000000001',
   'f0000000-0000-0000-0000-000000000003');

SELECT setval(
  'change_number_seq',
  GREATEST(
    (SELECT last_value FROM change_number_seq),
    COALESCE((
      SELECT MAX(NULLIF(regexp_replace(number, '[^0-9]', '', 'g'), '')::bigint)
        FROM changes
    ), 1)
  )
);

INSERT INTO major_incidents (
  id, tenant_id, title, number, description, status, priority,
  affected_service_ids, created_by, assigned_team_id, primary_incident_id
) VALUES (
  'f3000000-0000-0000-0000-000000000001',
  'a0000000-0000-0000-0000-000000000001',
  'Corporate mail outage',
  'MI0000901',
  'Mail delivery is failing for the company.',
  'declared',
  1,
  ARRAY['a6000000-0000-0000-0000-000000000001']::uuid[],
  'b0000000-0000-0000-0000-000000000001',
  'a5000000-0000-0000-0000-000000000001',
  'f1000000-0000-0000-0000-000000000001'
);

UPDATE configuration_items
   SET managed_by = 'b0000000-0000-0000-0000-000000000001',
       supported_by = CASE name
         WHEN 'web-prod-01' THEN 'a5000000-0000-0000-0000-000000000006'::uuid
         WHEN 'web-prod-02' THEN 'a5000000-0000-0000-0000-000000000006'::uuid
         WHEN 'db-prod-01' THEN 'a5000000-0000-0000-0000-000000000004'::uuid
         WHEN 'nova-api' THEN 'a5000000-0000-0000-0000-000000000003'::uuid
         WHEN 'fw-prod-01' THEN 'a5000000-0000-0000-0000-000000000002'::uuid
       END,
       location_id = '1a000000-0000-0000-0000-000000000001'
 WHERE tenant_id = 'a0000000-0000-0000-0000-000000000001'
   AND id IN (
     'f0000000-0000-0000-0000-000000000001',
     'f0000000-0000-0000-0000-000000000002',
     'f0000000-0000-0000-0000-000000000003',
     'f0000000-0000-0000-0000-000000000004',
     'f0000000-0000-0000-0000-000000000005'
   );

SELECT setval(
  'incident_number_seq',
  GREATEST(
    (SELECT last_value FROM incident_number_seq),
    COALESCE((
      SELECT MAX(NULLIF(regexp_replace(number, '[^0-9]', '', 'g'), '')::bigint)
        FROM incidents
    ), 1000)
  ),
  true
);

-- ============================================================
-- DONE SCHEMA READY
-- ============================================================
