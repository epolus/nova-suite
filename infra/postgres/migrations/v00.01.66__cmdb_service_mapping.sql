-- SPDX-License-Identifier: AGPL-3.0-only
-- Link operational ITSM services to CMDB Business Service CIs, show blast-radius
-- impact as dependents, and map service-health alerts through that CMDB tree.

ALTER TABLE services
  ADD COLUMN IF NOT EXISTS cmdb_ci_id uuid REFERENCES configuration_items(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_services_tenant_cmdb_ci
  ON services(tenant_id, cmdb_ci_id)
  WHERE cmdb_ci_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_services_cmdb_ci
  ON services(tenant_id, cmdb_ci_id)
  WHERE cmdb_ci_id IS NOT NULL;

-- Impact = CIs that would be affected if this CI goes down (dependents).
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
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nova_runtime') THEN
    GRANT EXECUTE ON FUNCTION service_health_alert_links() TO nova_runtime;
    GRANT EXECUTE ON FUNCTION cmdb_impact_analysis(uuid, integer) TO nova_runtime;
  END IF;
END $$;

-- Seed Business Service CIs for the Acme tenant and link the operational services.
INSERT INTO configuration_items (id, tenant_id, class_id, name, display_name, status, environment, attributes)
SELECT v.id, t.id, c.id, v.name, v.display_name, 'installed', 'production', v.attributes::jsonb
  FROM tenants t
  JOIN ci_classes c ON c.tenant_id = t.id AND c.name = 'business_service'
  CROSS JOIN (VALUES
    ('f7000000-0000-0000-0000-000000000001'::uuid, 'email-service', 'Email Service', '{"tier":"gold"}'),
    ('f7000000-0000-0000-0000-000000000002'::uuid, 'vpn-service', 'VPN', '{"tier":"gold"}'),
    ('f7000000-0000-0000-0000-000000000003'::uuid, 'sap-erp', 'SAP ERP', '{"tier":"gold"}'),
    ('f7000000-0000-0000-0000-000000000004'::uuid, 'corporate-network', 'Corporate Network', '{"tier":"gold"}'),
    ('f7000000-0000-0000-0000-000000000005'::uuid, 'file-storage', 'File Storage', '{"tier":"silver"}')
  ) AS v(id, name, display_name, attributes)
 WHERE t.id = 'a0000000-0000-0000-0000-000000000001'
   AND NOT EXISTS (
     SELECT 1 FROM configuration_items ci
      WHERE ci.tenant_id = t.id AND (ci.id = v.id OR ci.name = v.name)
   );

INSERT INTO ci_relationships (tenant_id, source_ci_id, target_ci_id, relationship_type, notes)
SELECT 'a0000000-0000-0000-0000-000000000001', src, tgt, rel, notes
  FROM (VALUES
    ('f7000000-0000-0000-0000-000000000003'::uuid, 'f0000000-0000-0000-0000-000000000004'::uuid, 'depends_on', 'SAP uses the Nova API'),
    ('f7000000-0000-0000-0000-000000000003'::uuid, 'f0000000-0000-0000-0000-000000000003'::uuid, 'depends_on', 'SAP data store'),
    ('f7000000-0000-0000-0000-000000000004'::uuid, 'f0000000-0000-0000-0000-000000000005'::uuid, 'depends_on', 'Network perimeter'),
    ('f7000000-0000-0000-0000-000000000001'::uuid, 'f0000000-0000-0000-0000-000000000001'::uuid, 'depends_on', 'Mail delivery path'),
    ('f7000000-0000-0000-0000-000000000001'::uuid, 'f6000000-0000-0000-0000-000000000007'::uuid, 'depends_on', 'Email service uses the mail gateway'),
    ('f7000000-0000-0000-0000-000000000002'::uuid, 'f6000000-0000-0000-0000-000000000002'::uuid, 'depends_on', 'VPN service uses the concentrator'),
    ('f7000000-0000-0000-0000-000000000004'::uuid, 'f6000000-0000-0000-0000-000000000004'::uuid, 'depends_on', 'Corporate network uses the core switch'),
    ('f7000000-0000-0000-0000-000000000005'::uuid, 'f0000000-0000-0000-0000-000000000003'::uuid, 'depends_on', 'File storage uses the production database')
  ) AS v(src, tgt, rel, notes)
 WHERE EXISTS (SELECT 1 FROM configuration_items WHERE id = v.src)
   AND EXISTS (SELECT 1 FROM configuration_items WHERE id = v.tgt)
   AND NOT EXISTS (
     SELECT 1 FROM ci_relationships r
      WHERE r.tenant_id = 'a0000000-0000-0000-0000-000000000001'
        AND r.source_ci_id = v.src
        AND r.target_ci_id = v.tgt
        AND r.relationship_type = v.rel
   );

UPDATE services s
   SET cmdb_ci_id = v.ci_id
  FROM (VALUES
    ('a6000000-0000-0000-0000-000000000001'::uuid, 'f7000000-0000-0000-0000-000000000001'::uuid),
    ('a6000000-0000-0000-0000-000000000002'::uuid, 'f7000000-0000-0000-0000-000000000002'::uuid),
    ('a6000000-0000-0000-0000-000000000003'::uuid, 'f7000000-0000-0000-0000-000000000003'::uuid),
    ('a6000000-0000-0000-0000-000000000004'::uuid, 'f7000000-0000-0000-0000-000000000004'::uuid),
    ('a6000000-0000-0000-0000-000000000005'::uuid, 'f7000000-0000-0000-0000-000000000005'::uuid)
  ) AS v(service_id, ci_id)
 WHERE s.id = v.service_id
   AND s.cmdb_ci_id IS NULL
   AND EXISTS (SELECT 1 FROM configuration_items ci WHERE ci.id = v.ci_id);
