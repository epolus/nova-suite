-- SPDX-License-Identifier: AGPL-3.0-only
-- ITAM: supplier contracts, software entitlements, and Jamf discovery.

CREATE TABLE IF NOT EXISTS suppliers (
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
CREATE INDEX IF NOT EXISTS idx_suppliers_tenant ON suppliers(tenant_id, is_active);

CREATE TABLE IF NOT EXISTS supplier_contracts (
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
CREATE INDEX IF NOT EXISTS idx_supplier_contracts_tenant_status
  ON supplier_contracts(tenant_id, status, end_date);
CREATE INDEX IF NOT EXISTS idx_supplier_contracts_supplier
  ON supplier_contracts(tenant_id, supplier_id);

CREATE TABLE IF NOT EXISTS software_products (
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
CREATE INDEX IF NOT EXISTS idx_software_products_tenant ON software_products(tenant_id, name);

CREATE TABLE IF NOT EXISTS software_entitlements (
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
CREATE INDEX IF NOT EXISTS idx_software_entitlements_tenant
  ON software_entitlements(tenant_id, product_id);

CREATE TABLE IF NOT EXISTS software_entitlement_assignments (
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
CREATE UNIQUE INDEX IF NOT EXISTS uq_entitlement_assignment_user
  ON software_entitlement_assignments(tenant_id, entitlement_id, user_id)
  WHERE user_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_entitlement_assignment_asset
  ON software_entitlement_assignments(tenant_id, entitlement_id, asset_id)
  WHERE asset_id IS NOT NULL;

ALTER TABLE assets ADD COLUMN IF NOT EXISTS contract_id uuid
  REFERENCES supplier_contracts(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_assets_contract ON assets(tenant_id, contract_id)
  WHERE contract_id IS NOT NULL;

ALTER TABLE data_sources DROP CONSTRAINT IF EXISTS data_sources_source_type_check;
ALTER TABLE data_sources
  ADD CONSTRAINT data_sources_source_type_check
  CHECK (source_type IN ('csv_url', 'json_url', 'rest_api', 'sftp', 'intune', 'jamf'));

DROP TRIGGER IF EXISTS trg_suppliers_updated_at ON suppliers;
CREATE TRIGGER trg_suppliers_updated_at
  BEFORE UPDATE ON suppliers
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();
DROP TRIGGER IF EXISTS trg_supplier_contracts_updated_at ON supplier_contracts;
CREATE TRIGGER trg_supplier_contracts_updated_at
  BEFORE UPDATE ON supplier_contracts
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();
DROP TRIGGER IF EXISTS trg_software_products_updated_at ON software_products;
CREATE TRIGGER trg_software_products_updated_at
  BEFORE UPDATE ON software_products
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();
DROP TRIGGER IF EXISTS trg_software_entitlements_updated_at ON software_entitlements;
CREATE TRIGGER trg_software_entitlements_updated_at
  BEFORE UPDATE ON software_entitlements
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

ALTER TABLE suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE suppliers FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_suppliers ON suppliers;
CREATE POLICY tenant_isolation_suppliers ON suppliers
  FOR ALL USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

ALTER TABLE supplier_contracts ENABLE ROW LEVEL SECURITY;
ALTER TABLE supplier_contracts FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_supplier_contracts ON supplier_contracts;
CREATE POLICY tenant_isolation_supplier_contracts ON supplier_contracts
  FOR ALL USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

ALTER TABLE software_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE software_products FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_software_products ON software_products;
CREATE POLICY tenant_isolation_software_products ON software_products
  FOR ALL USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

ALTER TABLE software_entitlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE software_entitlements FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_software_entitlements ON software_entitlements;
CREATE POLICY tenant_isolation_software_entitlements ON software_entitlements
  FOR ALL USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

ALTER TABLE software_entitlement_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE software_entitlement_assignments FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_software_entitlement_assignments ON software_entitlement_assignments;
CREATE POLICY tenant_isolation_software_entitlement_assignments ON software_entitlement_assignments
  FOR ALL USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE suppliers TO nova_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE supplier_contracts TO nova_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE software_products TO nova_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE software_entitlements TO nova_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE software_entitlement_assignments TO nova_runtime;
