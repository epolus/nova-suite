-- SPDX-License-Identifier: AGPL-3.0-only
-- Service health maps firing alerts onto catalog services without opening alert
-- rows to roles that cannot read alerts. The function is tenant-scoped and
-- returns only the fields the health rollup needs.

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
  WITH tenant AS (
    SELECT NULLIF(current_tenant_id(), '00000000-0000-0000-0000-000000000000'::uuid) AS id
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
  END IF;
END $$;

-- Demo catalog so a fresh or existing Acme tenant can show service health.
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
)
SELECT v.id, v.tenant_id, v.number, v.title, v.description, v.status::incident_status_enum,
       v.impact, v.urgency, v.priority, v.assigned_to, v.assignment_group_id, v.caller_id,
       v.service_id, v.configuration_item_id, v.company_id, v.opened_via::incident_opened_via_enum,
       v.sla_due_at, v.sla_breached
  FROM (VALUES
    ('f1000000-0000-0000-0000-000000000001'::uuid,
     'a0000000-0000-0000-0000-000000000001'::uuid,
     'INC0000901',
     'Mailbox delivery delayed',
     'Users cannot send or receive mail. The production web tier is returning errors.',
     'in_progress', 'high', 'high', 1,
     'b0000000-0000-0000-0000-000000000002'::uuid,
     'a5000000-0000-0000-0000-000000000001'::uuid,
     'b0000000-0000-0000-0000-000000000003'::uuid,
     'a6000000-0000-0000-0000-000000000001'::uuid,
     'f0000000-0000-0000-0000-000000000001'::uuid,
     'a4000000-0000-0000-0000-000000000001'::uuid,
     'monitoring',
     now() - interval '20 minutes',
     true),
    ('f1000000-0000-0000-0000-000000000002'::uuid,
     'a0000000-0000-0000-0000-000000000001'::uuid,
     'INC0000902',
     'VPN disconnects for remote staff',
     'Remote users drop off the VPN every few minutes.',
     'assigned', 'medium', 'medium', 3,
     'b0000000-0000-0000-0000-000000000005'::uuid,
     'a5000000-0000-0000-0000-000000000002'::uuid,
     'b0000000-0000-0000-0000-000000000009'::uuid,
     'a6000000-0000-0000-0000-000000000002'::uuid,
     'f0000000-0000-0000-0000-000000000005'::uuid,
     'a4000000-0000-0000-0000-000000000001'::uuid,
     'phone',
     now() + interval '6 hours',
     false),
    ('f1000000-0000-0000-0000-000000000003'::uuid,
     'a0000000-0000-0000-0000-000000000001'::uuid,
     'INC0000903',
     'SAP login latency',
     'Finance users report slow SAP logins. Resolution clock has breached.',
     'in_progress', 'medium', 'high', 3,
     'b0000000-0000-0000-0000-000000000007'::uuid,
     'a5000000-0000-0000-0000-000000000003'::uuid,
     'b0000000-0000-0000-0000-000000000010'::uuid,
     'a6000000-0000-0000-0000-000000000003'::uuid,
     'f0000000-0000-0000-0000-000000000003'::uuid,
     'a4000000-0000-0000-0000-000000000001'::uuid,
     'ess',
     now() - interval '2 hours',
     true)
  ) AS v(id, tenant_id, number, title, description, status, impact, urgency, priority,
         assigned_to, assignment_group_id, caller_id, service_id, configuration_item_id,
         company_id, opened_via, sla_due_at, sla_breached)
 WHERE EXISTS (SELECT 1 FROM tenants t WHERE t.id = v.tenant_id)
   AND EXISTS (SELECT 1 FROM services s WHERE s.id = v.service_id)
   AND EXISTS (SELECT 1 FROM configuration_items ci WHERE ci.id = v.configuration_item_id)
   AND NOT EXISTS (
     SELECT 1 FROM incidents i WHERE i.tenant_id = v.tenant_id AND i.number = v.number
   );

INSERT INTO alerts (
  id, tenant_id, number, source, fingerprint, status, severity, title,
  configuration_item_id, incident_id, event_count, first_seen_at, last_seen_at
)
SELECT v.id, v.tenant_id, v.number, v.source, v.fingerprint, 'firing', v.severity, v.title,
       v.configuration_item_id, v.incident_id, 3, now() - interval '40 minutes', now() - interval '2 minutes'
  FROM (VALUES
    ('f2000000-0000-0000-0000-000000000001'::uuid,
     'a0000000-0000-0000-0000-000000000001'::uuid,
     'ALT0000901', 'alertmanager', 'web-prod-01-http', 'critical',
     'HTTP 5xx on web-prod-01',
     'f0000000-0000-0000-0000-000000000001'::uuid,
     'f1000000-0000-0000-0000-000000000001'::uuid),
    ('f2000000-0000-0000-0000-000000000002'::uuid,
     'a0000000-0000-0000-0000-000000000001'::uuid,
     'ALT0000902', 'zabbix', 'db-prod-01-latency', 'warning',
     'Database latency high on db-prod-01',
     'f0000000-0000-0000-0000-000000000003'::uuid,
     'f1000000-0000-0000-0000-000000000003'::uuid)
  ) AS v(id, tenant_id, number, source, fingerprint, severity, title, configuration_item_id, incident_id)
 WHERE EXISTS (SELECT 1 FROM tenants t WHERE t.id = v.tenant_id)
   AND EXISTS (SELECT 1 FROM configuration_items ci WHERE ci.id = v.configuration_item_id)
   AND NOT EXISTS (
     SELECT 1 FROM alerts a WHERE a.tenant_id = v.tenant_id AND a.number = v.number
   );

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
)
SELECT 'f4000000-0000-0000-0000-000000000001',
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
 WHERE EXISTS (SELECT 1 FROM tenants t WHERE t.id = 'a0000000-0000-0000-0000-000000000001')
   AND EXISTS (SELECT 1 FROM services s WHERE s.id = 'a6000000-0000-0000-0000-000000000003')
   AND NOT EXISTS (
     SELECT 1 FROM changes c
      WHERE c.tenant_id = 'a0000000-0000-0000-0000-000000000001'
        AND c.number = 'CHG0000901'
   );

INSERT INTO change_cis (tenant_id, change_id, ci_id)
SELECT 'a0000000-0000-0000-0000-000000000001',
       v.change_id,
       'f0000000-0000-0000-0000-000000000003'
  FROM (VALUES
    ('ac000000-0000-0000-0000-000000000001'::uuid),
    ('f4000000-0000-0000-0000-000000000001'::uuid)
  ) AS v(change_id)
 WHERE EXISTS (SELECT 1 FROM changes c WHERE c.id = v.change_id)
   AND EXISTS (SELECT 1 FROM configuration_items ci WHERE ci.id = 'f0000000-0000-0000-0000-000000000003')
   AND NOT EXISTS (
     SELECT 1 FROM change_cis cc
      WHERE cc.change_id = v.change_id
        AND cc.ci_id = 'f0000000-0000-0000-0000-000000000003'
   );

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
)
SELECT 'f3000000-0000-0000-0000-000000000001',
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
 WHERE EXISTS (SELECT 1 FROM tenants t WHERE t.id = 'a0000000-0000-0000-0000-000000000001')
   AND EXISTS (SELECT 1 FROM incidents i WHERE i.id = 'f1000000-0000-0000-0000-000000000001')
   AND NOT EXISTS (
     SELECT 1 FROM major_incidents mi
      WHERE mi.tenant_id = 'a0000000-0000-0000-0000-000000000001'
        AND mi.number = 'MI0000901'
   );
