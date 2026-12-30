-- SPDX-License-Identifier: AGPL-3.0-only
-- ============================================================
-- Nova Suite – Scenario demo data
-- Connected Acme stories plus a thin MSP tenant slice.
-- Closed records are SQL history. Open Temporal-backed records
-- are inserted at a workflow-safe start state and queued in
-- workflow_start_jobs for the engine dispatcher.
-- ============================================================

SELECT set_config('app.current_tenant_id', 'a0000000-0000-0000-0000-000000000001', false);
SELECT set_config('app.current_user_id', 'b0000000-0000-0000-0000-000000000001', false);
SELECT set_config('app.current_user_roles', 'admin', false);

DO $$
DECLARE
  tenant uuid := 'a0000000-0000-0000-0000-000000000001';
  admin_id uuid := 'b0000000-0000-0000-0000-000000000001';
  fulfiller_id uuid := 'b0000000-0000-0000-0000-000000000002';
  jane_id uuid := 'b0000000-0000-0000-0000-000000000003';
  knowledge_id uuid := 'b0000000-0000-0000-0000-000000000004';
  network_id uuid := 'b0000000-0000-0000-0000-000000000005';
  dba_id uuid := 'b0000000-0000-0000-0000-000000000006';
  apps_id uuid := 'b0000000-0000-0000-0000-000000000007';
  changemgr_id uuid := 'b0000000-0000-0000-0000-000000000008';
  sales_id uuid := 'b0000000-0000-0000-0000-000000000009';
  finance_id uuid := 'b0000000-0000-0000-0000-000000000010';
  hr_id uuid := 'b0000000-0000-0000-0000-000000000011';
  acme_company uuid := 'a4000000-0000-0000-0000-000000000001';
  loc_zh uuid := '1a000000-0000-0000-0000-000000000001';
  loc_ge uuid := '1a000000-0000-0000-0000-000000000002';
  loc_remote uuid := '1a000000-0000-0000-0000-000000000003';
  grp_sd uuid := 'a5000000-0000-0000-0000-000000000001';
  grp_net uuid := 'a5000000-0000-0000-0000-000000000002';
  grp_app uuid := 'a5000000-0000-0000-0000-000000000003';
  grp_dba uuid := 'a5000000-0000-0000-0000-000000000004';
  svc_mail uuid := 'a6000000-0000-0000-0000-000000000001';
  svc_vpn uuid := 'a6000000-0000-0000-0000-000000000002';
  svc_sap uuid := 'a6000000-0000-0000-0000-000000000003';
  svc_net uuid := 'a6000000-0000-0000-0000-000000000004';
  item_laptop uuid := 'd0000000-0000-0000-0000-000000000001';
  item_sw uuid := 'd0000000-0000-0000-0000-000000000002';
  item_acct uuid := 'd0000000-0000-0000-0000-000000000003';
  item_help uuid := 'd0000000-0000-0000-0000-000000000004';
  item_group uuid := 'd0000000-0000-0000-0000-000000000005';
  ci_web1 uuid := 'f0000000-0000-0000-0000-000000000001';
  ci_web2 uuid := 'f0000000-0000-0000-0000-000000000002';
  ci_db uuid := 'f0000000-0000-0000-0000-000000000003';
  ci_api uuid := 'f0000000-0000-0000-0000-000000000004';
  ci_fw uuid := 'f0000000-0000-0000-0000-000000000005';
  inc_mail uuid := 'f1000000-0000-0000-0000-000000000001';
  inc_vpn uuid := 'f1000000-0000-0000-0000-000000000002';
  inc_sap uuid := 'f1000000-0000-0000-0000-000000000003';
  mi_mail uuid := 'f3000000-0000-0000-0000-000000000001';
  chg_pending uuid := 'ac000000-0000-0000-0000-000000000001';
  chg_sap uuid := 'f4000000-0000-0000-0000-000000000001';
  cat_hw uuid;
  cat_sw uuid;
  cat_net uuid;
  cat_email uuid;
  cat_vpn uuid;
  cat_laptop uuid;
  sla_p1 uuid;
  sla_p2 uuid;
  sla_p3 uuid;
  sla_p4 uuid;
  sla_p5 uuid;
  res_perm uuid;
  res_wa uuid;
  kb_base uuid := 'cb000000-0000-0000-0000-000000000001';
  kb_cat_inc uuid;
  kb_cat_svc uuid;
  q1 uuid; q2 uuid; q3 uuid; q4 uuid; q5 uuid;
  pw text := '$2b$10$WI5eBebgKFrYIXgHEKUdF.X7ogfJWMaDkLg7UUOb2paF8sUAjxf4y';
BEGIN
  SELECT id INTO cat_hw FROM incident_categories WHERE tenant_id = tenant AND name = 'Hardware' AND parent_id IS NULL;
  SELECT id INTO cat_sw FROM incident_categories WHERE tenant_id = tenant AND name = 'Software' AND parent_id IS NULL;
  SELECT id INTO cat_net FROM incident_categories WHERE tenant_id = tenant AND name = 'Network' AND parent_id IS NULL;
  SELECT id INTO cat_email FROM incident_categories WHERE tenant_id = tenant AND name = 'Email';
  SELECT id INTO cat_vpn FROM incident_categories WHERE tenant_id = tenant AND name = 'VPN';
  SELECT id INTO cat_laptop FROM incident_categories WHERE tenant_id = tenant AND name = 'Laptop';
  SELECT id INTO sla_p1 FROM sla_definitions WHERE tenant_id = tenant AND name = 'P1 Critical';
  SELECT id INTO sla_p2 FROM sla_definitions WHERE tenant_id = tenant AND name = 'P2 High';
  SELECT id INTO sla_p3 FROM sla_definitions WHERE tenant_id = tenant AND name = 'P3 Medium';
  SELECT id INTO sla_p4 FROM sla_definitions WHERE tenant_id = tenant AND name = 'P4 Low';
  SELECT id INTO sla_p5 FROM sla_definitions WHERE tenant_id = tenant AND name = 'P5 Planning';
  SELECT id INTO res_perm FROM incident_resolution_codes WHERE tenant_id = tenant AND code = 'solved_permanently';
  SELECT id INTO res_wa FROM incident_resolution_codes WHERE tenant_id = tenant AND code = 'solved_workaround';
  SELECT id INTO kb_cat_inc FROM knowledge_categories WHERE tenant_id = tenant AND name = 'Incidents';
  SELECT id INTO kb_cat_svc FROM knowledge_categories WHERE tenant_id = tenant AND name = 'Services';
  SELECT id INTO q1 FROM change_risk_questions WHERE tenant_id = tenant AND sort_order = 10;
  SELECT id INTO q2 FROM change_risk_questions WHERE tenant_id = tenant AND sort_order = 20;
  SELECT id INTO q3 FROM change_risk_questions WHERE tenant_id = tenant AND sort_order = 30;
  SELECT id INTO q4 FROM change_risk_questions WHERE tenant_id = tenant AND sort_order = 40;
  SELECT id INTO q5 FROM change_risk_questions WHERE tenant_id = tenant AND sort_order = 50;

  -- Extra persona and role grants
  INSERT INTO users (
    id, tenant_id, user_id, email, password_hash, first_name, last_name, display_name, title,
    phone, location, timezone, employee_type, company, preferred_language, start_date,
    department_id, cost_center_id, manager_id
  ) VALUES (
    hr_id, tenant, 'EMP011', 'hr@acme.local', pw, 'Hannah', 'Recruiting', 'Hannah Recruiting', 'HR Business Partner',
    '+41 20 555 0111', 'Zurich HQ', 'Europe/Zurich', 'employee', acme_company, 'de', '2023-04-01',
    'a1000000-0000-0000-0000-000000000004', 'a2000000-0000-0000-0000-000000000004', admin_id
  );
  UPDATE departments SET manager_id = hr_id WHERE id = 'a1000000-0000-0000-0000-000000000004';
  UPDATE cost_centers SET responsible_user_id = hr_id WHERE id = 'a2000000-0000-0000-0000-000000000004';

  INSERT INTO roles (id, tenant_id, name, description) VALUES
    ('a3000000-0000-0000-0000-00000000001e', tenant, 'platform_admin', 'MSP platform tenant lifecycle');

  INSERT INTO user_roles (tenant_id, user_id, role_id) VALUES
    (tenant, admin_id, 'a3000000-0000-0000-0000-000000000007'),
    (tenant, admin_id, 'a3000000-0000-0000-0000-000000000009'),
    (tenant, admin_id, 'a3000000-0000-0000-0000-000000000010'),
    (tenant, admin_id, 'a3000000-0000-0000-0000-000000000012'),
    (tenant, admin_id, 'a3000000-0000-0000-0000-000000000013'),
    (tenant, admin_id, 'a3000000-0000-0000-0000-000000000014'),
    (tenant, admin_id, 'a3000000-0000-0000-0000-000000000016'),
    (tenant, admin_id, 'a3000000-0000-0000-0000-000000000017'),
    (tenant, admin_id, 'a3000000-0000-0000-0000-000000000018'),
    (tenant, admin_id, 'a3000000-0000-0000-0000-000000000019'),
    (tenant, admin_id, 'a3000000-0000-0000-0000-00000000001d'),
    (tenant, admin_id, 'a3000000-0000-0000-0000-00000000001e'),
    (tenant, fulfiller_id, 'a3000000-0000-0000-0000-000000000007'),
    (tenant, fulfiller_id, 'a3000000-0000-0000-0000-000000000016'),
    (tenant, knowledge_id, 'a3000000-0000-0000-0000-000000000012'),
    (tenant, network_id, 'a3000000-0000-0000-0000-00000000001b'),
    (tenant, hr_id, 'a3000000-0000-0000-0000-000000000003');

  INSERT INTO assignment_group_roles (tenant_id, group_id, role_id) VALUES
    (tenant, grp_sd, 'a3000000-0000-0000-0000-000000000002'),
    (tenant, grp_net, 'a3000000-0000-0000-0000-000000000002'),
    (tenant, grp_app, 'a3000000-0000-0000-0000-000000000002');

  INSERT INTO user_preferences (tenant_id, user_id, scope, value) VALUES
    (tenant, admin_id, 'ui:locale', '{"value":"en"}'::jsonb),
    (tenant, jane_id, 'ui:locale', '{"value":"en"}'::jsonb),
    (tenant, sales_id, 'ui:locale', '{"value":"fr"}'::jsonb),
    (tenant, hr_id, 'ui:locale', '{"value":"de-ch"}'::jsonb);

  -- Calendar, extra SLAs, catalog extras
  INSERT INTO business_calendars (id, tenant_id, name, timezone, is_default) VALUES
    ('1b000000-0000-0000-0000-000000000001', tenant, 'Acme Zurich', 'Europe/Zurich', true);
  INSERT INTO business_hours (calendar_id, day_of_week, start_time, end_time) VALUES
    ('1b000000-0000-0000-0000-000000000001', 1, '08:00', '17:30'),
    ('1b000000-0000-0000-0000-000000000001', 2, '08:00', '17:30'),
    ('1b000000-0000-0000-0000-000000000001', 3, '08:00', '17:30'),
    ('1b000000-0000-0000-0000-000000000001', 4, '08:00', '17:30'),
    ('1b000000-0000-0000-0000-000000000001', 5, '08:00', '17:00');
  INSERT INTO holidays (calendar_id, holiday_date, name, recurs_annually) VALUES
    ('1b000000-0000-0000-0000-000000000001', '2026-01-01', 'New Year', true),
    ('1b000000-0000-0000-0000-000000000001', '2026-08-01', 'Swiss National Day', true),
    ('1b000000-0000-0000-0000-000000000001', '2026-12-25', 'Christmas', true),
    ('1b000000-0000-0000-0000-000000000001', '2026-12-26', 'St Stephen', true);

  INSERT INTO sla_definitions (tenant_id, name, description, process_type, resolution_hours, response_hours, sort_order) VALUES
    (tenant, 'Standard request', 'Default catalog request SLA', 'request', 72, 8, 60),
    (tenant, 'Problem investigation', 'Default problem SLA', 'problem', 120, 24, 70),
    (tenant, 'Normal change', 'Default change SLA', 'change', 168, 24, 80);

  INSERT INTO fulfillment_models (id, tenant_id, name, description, config) VALUES
    ('d3000000-0000-0000-0000-000000000001', tenant, 'Service Desk task',
     'Single manual task for simple catalog items',
     '{"tasks":[{"name":"Fulfill request","assigned_group_id":"a5000000-0000-0000-0000-000000000001","sla_hours":24}],"ci":{"enabled":false},"asset":{"enabled":false}}'::jsonb);

  INSERT INTO service_category_translations (tenant_id, category_id, locale, name, description) VALUES
    (tenant, 'c0000000-0000-0000-0000-000000000001', 'de', 'Hardware', 'Laptops, Monitore, Peripherie'),
    (tenant, 'c0000000-0000-0000-0000-000000000001', 'fr', 'Materiel', 'Ordinateurs portables et peripheriques'),
    (tenant, 'c0000000-0000-0000-0000-000000000002', 'de', 'Software', 'Anwendungen und Lizenzen'),
    (tenant, 'c0000000-0000-0000-0000-000000000003', 'de', 'Zugang und Konten', 'Zugriff und Benutzerkonten'),
    (tenant, 'c0000000-0000-0000-0000-000000000004', 'de', 'Allgemeine IT', 'Allgemeiner IT-Support');
  INSERT INTO service_item_translations (tenant_id, service_item_id, locale, name, short_description) VALUES
    (tenant, item_laptop, 'de', 'Neuer Laptop', 'Neuen Arbeitslaptop anfordern'),
    (tenant, item_laptop, 'fr', 'Nouvel ordinateur portable', 'Demander un nouvel ordinateur'),
    (tenant, item_sw, 'de', 'Softwareinstallation', 'Freigegebene Software installieren'),
    (tenant, item_help, 'de', 'Allgemeine IT-Hilfe', 'Hilfe bei einem IT-Problem');

  INSERT INTO rota_shifts (tenant_id, assignment_group_id, user_id, starts_at, ends_at, notes, created_by) VALUES
    (tenant, grp_sd, fulfiller_id, date_trunc('day', now()) + interval '7 hours', date_trunc('day', now()) + interval '19 hours', 'Service Desk day cover', admin_id),
    (tenant, grp_net, network_id, date_trunc('day', now()) + interval '7 hours', date_trunc('day', now()) + interval '19 hours', 'Network day cover', admin_id),
    (tenant, grp_sd, admin_id, date_trunc('day', now()) + interval '19 hours', date_trunc('day', now()) + interval '31 hours', 'Service Desk evening cover', admin_id);

  -- Structured CMDB
  INSERT INTO configuration_items (id, tenant_id, class_id, name, display_name, status, environment, attributes, managed_by, supported_by, location_id) VALUES
    ('f6000000-0000-0000-0000-000000000001', tenant, 'e0000000-0000-0000-0000-000000000001', 'mail-01', 'Mail relay', 'installed', 'production', '{"os":"Ubuntu 24.04","cpu_cores":8,"ram_gb":16,"ip_address":"10.0.1.20"}', admin_id, grp_sd, loc_zh),
    ('f6000000-0000-0000-0000-000000000002', tenant, 'e0000000-0000-0000-0000-000000000001', 'vpn-01', 'VPN concentrator host', 'installed', 'production', '{"os":"RHEL 9","cpu_cores":4,"ram_gb":16,"ip_address":"10.0.0.20"}', network_id, grp_net, loc_zh),
    ('f6000000-0000-0000-0000-000000000003', tenant, 'e0000000-0000-0000-0000-000000000003', 'mail-db-01', 'Mail database', 'installed', 'production', '{"engine":"PostgreSQL","version":"16","port":5432,"max_connections":200}', dba_id, grp_dba, loc_zh),
    ('f6000000-0000-0000-0000-000000000004', tenant, 'e0000000-0000-0000-0000-000000000019', 'sw-core-01', 'Core switch', 'installed', 'production', '{"ip_address":"10.0.0.2","firmware_version":"17.9"}', network_id, grp_net, loc_zh),
    ('f6000000-0000-0000-0000-000000000005', tenant, 'e0000000-0000-0000-0000-000000000018', 'rt-branch-ge', 'Geneva branch router', 'installed', 'production', '{"ip_address":"10.2.0.1","firmware_version":"17.9"}', network_id, grp_net, loc_ge),
    ('f6000000-0000-0000-0000-000000000006', tenant, 'e0000000-0000-0000-0000-000000000005', 'lap-jane-01', 'Jane laptop', 'installed', 'production', '{"os":"macOS","asset_tag":"LAP-JANE"}', admin_id, grp_sd, loc_zh),
    ('f6000000-0000-0000-0000-000000000007', tenant, 'e0000000-0000-0000-0000-000000000002', 'mail-gateway', 'Mail gateway', 'installed', 'production', '{"version":"4.2.1","language":"Go","port":25,"url":"https://mail.acme.local"}', apps_id, grp_app, loc_zh),
    ('f6000000-0000-0000-0000-000000000008', tenant, 'e0000000-0000-0000-0000-000000000021', 'lb-mail-01', 'Mail load balancer', 'installed', 'production', '{"ip_address":"10.0.1.5","firmware_version":"3.1"}', network_id, grp_net, loc_zh);

  INSERT INTO ci_relationships (tenant_id, source_ci_id, target_ci_id, relationship_type, notes) VALUES
    (tenant, 'f6000000-0000-0000-0000-000000000007', 'f6000000-0000-0000-0000-000000000001', 'runs_on', 'Gateway runs on mail relay'),
    (tenant, 'f6000000-0000-0000-0000-000000000007', 'f6000000-0000-0000-0000-000000000003', 'depends_on', 'Gateway stores mail state'),
    (tenant, 'f6000000-0000-0000-0000-000000000001', ci_web1, 'connected_to', NULL),
    (tenant, 'f6000000-0000-0000-0000-000000000002', ci_fw, 'connected_to', NULL),
    (tenant, 'f6000000-0000-0000-0000-000000000004', ci_fw, 'connected_to', NULL),
    (tenant, ci_api, 'f6000000-0000-0000-0000-000000000007', 'depends_on', 'API sends mail through gateway'),
    (tenant, 'f6000000-0000-0000-0000-000000000006', ci_fw, 'connected_to', NULL),
    (tenant, 'f7000000-0000-0000-0000-000000000001', 'f6000000-0000-0000-0000-000000000007', 'depends_on', 'Email service uses the mail gateway'),
    (tenant, 'f7000000-0000-0000-0000-000000000002', 'f6000000-0000-0000-0000-000000000002', 'depends_on', 'VPN service uses the concentrator'),
    (tenant, 'f7000000-0000-0000-0000-000000000004', 'f6000000-0000-0000-0000-000000000004', 'depends_on', 'Corporate network uses the core switch'),
    (tenant, 'f7000000-0000-0000-0000-000000000005', 'f0000000-0000-0000-0000-000000000003', 'depends_on', 'File storage uses the production database');

  INSERT INTO ci_history (tenant_id, ci_id, changed_by, change_type, field_name, old_value, new_value) VALUES
    (tenant, ci_db, dba_id, 'update', 'attributes.version', '16.1', '16.2');

  INSERT INTO assets (id, tenant_id, asset_tag, name, category, status, owner_user_id, linked_ci_id, vendor_name, purchase_cost, purchase_currency, purchase_date, warranty_expires_at) VALUES
    ('9a000000-0000-0000-0000-000000000001', tenant, 'LAP-JANE', 'Jane MacBook', 'hardware', 'in_use', jane_id, 'f6000000-0000-0000-0000-000000000006', 'Apple', 1890.00, 'CHF', '2024-03-12', '2027-03-12'),
    ('9a000000-0000-0000-0000-000000000002', tenant, 'LAP-STOCK-01', 'Spare ThinkPad', 'hardware', 'in_stock', NULL, NULL, 'Lenovo', 1420.00, 'CHF', '2025-11-02', '2028-11-02'),
    ('9a000000-0000-0000-0000-000000000003', tenant, 'SW-O365', 'Microsoft 365 E3', 'license', 'in_use', NULL, NULL, 'Microsoft', 32.00, 'CHF', '2026-01-01', '2026-12-31');
  INSERT INTO asset_assignments (tenant_id, asset_id, user_id, assigned_by, assigned_at, notes) VALUES
    (tenant, '9a000000-0000-0000-0000-000000000001', jane_id, admin_id, '2024-03-15', 'Issued at onboarding');

  INSERT INTO data_sources (id, tenant_id, name, description, entity_type, source_type, source_config, column_mapping, created_by) VALUES
    ('9d000000-0000-0000-0000-000000000001', tenant, 'Laptop CSV import', 'Sample hardware feed', 'configuration_items', 'csv_url',
     '{"url":"https://example.invalid/acme-laptops.csv"}'::jsonb, '{"name":"hostname","display_name":"name"}'::jsonb, admin_id);

  -- Enrich the always-on service-health incidents
  UPDATE incidents SET
    category_id = cat_email, category = 'Software', company_id = acme_company, location_id = loc_zh,
    sla_definition_id = sla_p1, response_due_at = created_at + interval '1 hour',
    responded_at = created_at + interval '12 minutes', opened_via = 'monitoring'
  WHERE id = inc_mail;
  UPDATE incidents SET
    category_id = cat_vpn, category = 'Network', company_id = acme_company, location_id = loc_remote,
    sla_definition_id = sla_p3, response_due_at = created_at + interval '4 hours',
    responded_at = created_at + interval '20 minutes'
  WHERE id = inc_vpn;
  UPDATE incidents SET
    category_id = cat_sw, category = 'Software', company_id = acme_company, location_id = loc_zh,
    sla_definition_id = sla_p3, response_due_at = created_at + interval '4 hours',
    responded_at = created_at + interval '15 minutes'
  WHERE id = inc_sap;

  INSERT INTO incident_journal (tenant_id, incident_id, author_id, entry_type, content, is_customer_visible, created_at) VALUES
    (tenant, inc_mail, fulfiller_id, 'comment', 'Incident created with priority 1. Mail gateway is returning 5xx.', true, now() - interval '38 minutes'),
    (tenant, inc_mail, fulfiller_id, 'work_note', 'web-prod-01 health checks failing. Checking mail relay and gateway.', false, now() - interval '30 minutes'),
    (tenant, inc_vpn, network_id, 'comment', 'Incident created with priority 3. Collecting VPN client logs.', true, now() - interval '3 hours'),
    (tenant, inc_sap, apps_id, 'work_note', 'Incident created with priority 3. Index rebuild is already in the maintenance window.', false, now() - interval '90 minutes');

  INSERT INTO incident_watchers (tenant_id, incident_id, user_id, list_type) VALUES
    (tenant, inc_mail, admin_id, 'watch'),
    (tenant, inc_vpn, sales_id, 'watch'),
    (tenant, inc_sap, finance_id, 'watch');
  INSERT INTO incident_affected_cis (tenant_id, incident_id, ci_id, role) VALUES
    (tenant, inc_mail, ci_web1, 'affected'),
    (tenant, inc_mail, 'f6000000-0000-0000-0000-000000000007', 'impacted'),
    (tenant, inc_sap, ci_db, 'affected')
  ON CONFLICT (incident_id, ci_id, role) DO NOTHING;
  INSERT INTO incident_tasks (id, tenant_id, incident_id, number, title, status, priority, assignment_group_id, assigned_to, created_by) VALUES
    ('7c000000-0000-0000-0000-000000000001', tenant, inc_mail, 'ITASK0001001', 'Restore mail gateway', 'in_progress', 1, grp_app, apps_id, fulfiller_id),
    ('7c000000-0000-0000-0000-000000000002', tenant, inc_vpn, 'ITASK0001002', 'Collect VPN client traces', 'pending', 3, grp_net, network_id, network_id);

  -- Major incident war room
  INSERT INTO major_incident_participants (tenant_id, major_incident_id, role, user_id, assigned_by) VALUES
    (tenant, mi_mail, 'commander', admin_id, admin_id),
    (tenant, mi_mail, 'comms_lead', fulfiller_id, admin_id),
    (tenant, mi_mail, 'scribe', knowledge_id, admin_id),
    (tenant, mi_mail, 'resolver', apps_id, admin_id);
  INSERT INTO major_incident_related_incidents (tenant_id, major_incident_id, incident_id, link_reason) VALUES
    (tenant, mi_mail, inc_mail, 'Primary mailbox outage');
  INSERT INTO major_incident_stakeholder_updates (tenant_id, major_incident_id, author_id, audience, subject, body) VALUES
    (tenant, mi_mail, fulfiller_id, 'external', 'Mail disruption', 'Mail is currently delayed. IT is working on the gateway.');
  INSERT INTO major_incident_events (tenant_id, major_incident_id, event_type, payload, actor_user_id) VALUES
    (tenant, mi_mail, 'declared', '{"priority":1}'::jsonb, admin_id);
  INSERT INTO major_incident_comm_plans (id, tenant_id, major_incident_id, name, audience, cadence_minutes) VALUES
    ('7d000000-0000-0000-0000-000000000001', tenant, mi_mail, 'Company updates', 'all staff', 30);
  INSERT INTO major_incident_comm_tasks (tenant_id, plan_id, title, status, due_at) VALUES
    (tenant, '7d000000-0000-0000-0000-000000000001', 'Post next stakeholder update', 'pending', now() + interval '20 minutes');

  -- Closed historical MI + postmortem
  INSERT INTO incidents (
    id, tenant_id, number, title, description, status, impact, urgency, priority,
    assigned_to, assignment_group_id, caller_id, service_id, configuration_item_id,
    category_id, category, company_id, location_id, opened_via,
    sla_definition_id, sla_due_at, response_due_at, sla_breached, responded_at,
    resolution_code_id, resolution_notes, resolved_by, resolved_at, closed_at, created_at
  ) VALUES (
    'f1100000-0000-0000-0000-000000000001', tenant, 'INC0001001',
    'Core switch reboot loop', 'Core switch rebooted repeatedly and dropped the Zurich LAN.',
    'closed', 'high', 'high', 1, network_id, grp_net, jane_id, svc_net, 'f6000000-0000-0000-0000-000000000004',
    cat_net, 'Network', acme_company, loc_zh, 'monitoring',
    sla_p1, now() - interval '18 days', now() - interval '20 days' + interval '1 hour', false, now() - interval '20 days' + interval '20 minutes',
    res_perm, 'Replaced the supervisor module and restored the core switch.', network_id,
    now() - interval '19 days', now() - interval '18 days', now() - interval '20 days'
  );
  INSERT INTO major_incidents (
    id, tenant_id, title, number, description, status, priority, affected_service_ids,
    created_by, assigned_team_id, primary_incident_id, resolved_at, declared_major_at
  ) VALUES (
    'f3000000-0000-0000-0000-000000000002', tenant, 'Zurich LAN outage', 'MI0001001',
    'Core switch failure isolated the Zurich office.', 'resolved', 1,
    ARRAY[svc_net]::uuid[], admin_id, grp_net, 'f1100000-0000-0000-0000-000000000001',
    now() - interval '19 days', now() - interval '20 days'
  );
  INSERT INTO postmortems (id, tenant_id, major_incident_id, status, root_causes, contributing_factors, action_items, authored_by, published_at) VALUES
    ('7e000000-0000-0000-0000-000000000001', tenant, 'f3000000-0000-0000-0000-000000000002', 'published',
     ARRAY['Failed supervisor module'], ARRAY['No spare supervisor on site'],
     '[{"id":"ai-1","title":"Stock a spare core supervisor","owner":"Network Operations"}]'::jsonb,
     network_id, now() - interval '17 days');

  -- Operational incident mix
  INSERT INTO incidents (
    id, tenant_id, number, title, description, status, impact, urgency, priority,
    assigned_to, assignment_group_id, caller_id, service_id, configuration_item_id,
    category_id, category, company_id, location_id, opened_via, pending_reason,
    sla_definition_id, sla_due_at, response_due_at, sla_breached, sla_paused_at, responded_at,
    resolution_code_id, resolution_notes, resolved_by, resolved_at, closed_at, created_at
  ) VALUES
    ('f1100000-0000-0000-0000-000000000002', tenant, 'INC0001002', 'Cannot print from Finance', 'Finance printers reject jobs after the weekend.', 'new', 'low', 'medium', 4, NULL, grp_sd, finance_id, NULL, NULL, cat_hw, 'Hardware', acme_company, loc_zh, 'ess', NULL, sla_p4, now() + interval '40 hours', now() + interval '7 hours', false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, now() - interval '2 hours'),
    ('f1100000-0000-0000-0000-000000000003', tenant, 'INC0001003', 'VPN drops for Geneva sales', 'Sales users in Geneva lose VPN every few minutes.', 'assigned', 'medium', 'high', 2, network_id, grp_net, sales_id, svc_vpn, 'f6000000-0000-0000-0000-000000000005', cat_vpn, 'Network', acme_company, loc_ge, 'phone', NULL, sla_p2, now() + interval '6 hours', now() + interval '90 minutes', false, NULL, now() - interval '30 minutes', NULL, NULL, NULL, NULL, NULL, now() - interval '3 hours'),
    ('f1100000-0000-0000-0000-000000000004', tenant, 'INC0001004', 'Outlook search returns no mail', 'Jane cannot find mail older than today.', 'in_progress', 'medium', 'medium', 3, fulfiller_id, grp_sd, jane_id, svc_mail, 'f6000000-0000-0000-0000-000000000007', cat_email, 'Software', acme_company, loc_zh, 'ess', NULL, sla_p3, now() + interval '18 hours', now() + interval '2 hours', false, NULL, now() - interval '50 minutes', NULL, NULL, NULL, NULL, NULL, now() - interval '5 hours'),
    ('f1100000-0000-0000-0000-000000000005', tenant, 'INC0001005', 'Waiting on vendor laptop part', 'Jane laptop hinge is broken; part is on order.', 'pending', 'low', 'low', 5, fulfiller_id, grp_sd, jane_id, NULL, 'f6000000-0000-0000-0000-000000000006', cat_laptop, 'Hardware', acme_company, loc_zh, 'walk_in', 'waiting_for_vendor', sla_p5, now() + interval '2 days', now() + interval '20 hours', false, now() - interval '6 hours', now() - interval '1 day', NULL, NULL, NULL, NULL, NULL, now() - interval '3 days'),
    ('f1100000-0000-0000-0000-000000000006', tenant, 'INC0001006', 'Shared mailbox permissions missing', 'HR cannot open the recruiting mailbox.', 'resolved', 'medium', 'medium', 3, fulfiller_id, grp_sd, hr_id, svc_mail, NULL, cat_email, 'Software', acme_company, loc_zh, 'email', NULL, sla_p3, now() - interval '2 hours', now() - interval '20 hours', false, NULL, now() - interval '22 hours', res_perm, 'Mailbox permissions restored.', fulfiller_id, now() - interval '3 hours', NULL, now() - interval '1 day'),
    ('f1100000-0000-0000-0000-000000000007', tenant, 'INC0001007', 'WiFi drops on floor 2', 'Access point on floor 2 drops clients.', 'closed', 'medium', 'low', 4, network_id, grp_net, jane_id, svc_net, ci_fw, cat_net, 'Network', acme_company, loc_zh, 'ess', NULL, sla_p4, now() - interval '8 days', now() - interval '10 days', false, NULL, now() - interval '10 days', res_wa, 'Restarted the access point and scheduled a firmware window.', network_id, now() - interval '9 days', now() - interval '8 days', now() - interval '11 days'),
    ('f1100000-0000-0000-0000-000000000008', tenant, 'INC0001008', 'Duplicate VPN report', 'Second report of the same Geneva VPN drops.', 'cancelled', 'low', 'low', 5, network_id, grp_net, sales_id, svc_vpn, NULL, cat_vpn, 'Network', acme_company, loc_ge, 'ess', NULL, sla_p5, now() + interval '3 days', now() + interval '1 day', false, NULL, now() - interval '2 hours', NULL, 'Cancelled as duplicate of INC0001003.', network_id, NULL, NULL, now() - interval '2 hours'),
    ('f1100000-0000-0000-0000-000000000009', tenant, 'INC0001009', 'SAP password reset for contractor', 'Contractor cannot sign in to SAP.', 'closed', 'low', 'medium', 4, apps_id, grp_app, finance_id, svc_sap, ci_db, cat_sw, 'Software', acme_company, loc_zh, 'phone', NULL, sla_p4, now() - interval '4 days', now() - interval '6 days', false, NULL, now() - interval '6 days', res_perm, 'Password reset and MFA re-enrolled.', apps_id, now() - interval '5 days', now() - interval '4 days', now() - interval '6 days'),
    ('f1100000-0000-0000-0000-000000000010', tenant, 'INC0001010', 'VPN disconnects after sleep', 'Remote staff drop from VPN after laptop sleep.', 'in_progress', 'medium', 'medium', 3, network_id, grp_net, jane_id, svc_vpn, 'f6000000-0000-0000-0000-000000000002', cat_vpn, 'Network', acme_company, loc_remote, 'ess', NULL, sla_p3, now() - interval '2 hours', now() - interval '20 hours', true, NULL, now() - interval '22 hours', NULL, NULL, NULL, NULL, NULL, now() - interval '26 hours'),
    ('f1100000-0000-0000-0000-000000000011', tenant, 'INC0001011', 'VPN client fails MFA', 'MFA prompt never appears for VPN.', 'assigned', 'medium', 'high', 2, network_id, grp_net, sales_id, svc_vpn, 'f6000000-0000-0000-0000-000000000002', cat_vpn, 'Network', acme_company, loc_ge, 'phone', NULL, sla_p2, now() + interval '5 hours', now() + interval '1 hour', false, NULL, now() - interval '40 minutes', NULL, NULL, NULL, NULL, NULL, now() - interval '4 hours');

  UPDATE incidents SET duplicate_of_id = 'f1100000-0000-0000-0000-000000000003'
   WHERE id = 'f1100000-0000-0000-0000-000000000008';

  INSERT INTO incident_journal (tenant_id, incident_id, author_id, entry_type, content, is_customer_visible)
  SELECT tenant, i.id, COALESCE(i.assigned_to, fulfiller_id), 'comment',
         'Incident created with priority ' || i.priority || '. ' || i.title, true
    FROM incidents i
   WHERE i.tenant_id = tenant AND i.number LIKE 'INC00010%';

  INSERT INTO satisfaction_responses (tenant_id, incident_id, score, comment, submitted_at, token) VALUES
    (tenant, 'f1100000-0000-0000-0000-000000000007', 4, 'WiFi is stable again.', now() - interval '7 days', 'demo-csat-inc0001007'),
    (tenant, 'f1100000-0000-0000-0000-000000000009', 5, 'Quick reset, thanks.', now() - interval '3 days', 'demo-csat-inc0001009');

  INSERT INTO work_logs (tenant_id, entity_type, entity_id, user_id, minutes, worked_on, note) VALUES
    (tenant, 'incident', inc_mail, fulfiller_id, 45, CURRENT_DATE, 'Coordinated mail gateway recovery'),
    (tenant, 'incident', 'f1100000-0000-0000-0000-000000000007', network_id, 30, CURRENT_DATE - 9, 'Access point restart and monitoring');

  INSERT INTO incident_ai_suggestions (tenant_id, incident_id, suggested_category, suggested_category_id, suggested_impact, suggested_urgency, confidence, status) VALUES
    (tenant, 'f1100000-0000-0000-0000-000000000002', 'Hardware', cat_hw, 'low', 'medium', 0.8100, 'pending');

  INSERT INTO checklist_templates (id, tenant_id, name, entity_type, description) VALUES
    ('7f000000-0000-0000-0000-000000000001', tenant, 'Incident resolve', 'incident', 'Checks before resolving an incident');
  INSERT INTO checklist_template_items (id, tenant_id, template_id, label, sort_order, required) VALUES
    ('7f000000-0000-0000-0000-000000000011', tenant, '7f000000-0000-0000-0000-000000000001', 'Caller confirmed the fix', 10, true),
    ('7f000000-0000-0000-0000-000000000012', tenant, '7f000000-0000-0000-0000-000000000001', 'Resolution notes recorded', 20, true);
  INSERT INTO checklist_instances (id, tenant_id, entity_type, entity_id, template_id, template_name) VALUES
    ('7f000000-0000-0000-0000-000000000021', tenant, 'incident', 'f1100000-0000-0000-0000-000000000007', '7f000000-0000-0000-0000-000000000001', 'Incident resolve');
  INSERT INTO checklist_instance_items (tenant_id, instance_id, template_item_id, label, sort_order, required, is_done, done_by, done_at) VALUES
    (tenant, '7f000000-0000-0000-0000-000000000021', '7f000000-0000-0000-0000-000000000011', 'Caller confirmed the fix', 10, true, true, network_id, now() - interval '9 days'),
    (tenant, '7f000000-0000-0000-0000-000000000021', '7f000000-0000-0000-0000-000000000012', 'Resolution notes recorded', 20, true, true, network_id, now() - interval '9 days');

  INSERT INTO field_definitions (id, tenant_id, entity_type, field_key, label, field_type, sort_order) VALUES
    ('8a000000-0000-0000-0000-000000000001', tenant, 'incident', 'business_impact', 'Business impact notes', 'textarea', 10);
  INSERT INTO field_values (tenant_id, entity_type, entity_id, field_id, value_text) VALUES
    (tenant, 'incident', inc_mail, '8a000000-0000-0000-0000-000000000001', 'Company-wide mail delay during the outage.');

  -- Knowledge
  INSERT INTO knowledge_articles (id, tenant_id, number, title, content, category_id, knowledge_base_id, status, author_id, is_featured) VALUES
    ('9c000000-0000-0000-0000-000000000001', tenant, 'KB0001001', 'Reconnect VPN after sleep',
     'If VPN drops after sleep, toggle the client, confirm MFA, and reconnect to vpn.acme.local.',
     kb_cat_inc, kb_base, 'published', knowledge_id, true),
    ('9c000000-0000-0000-0000-000000000002', tenant, 'KB0001002', 'Mailbox permission request',
     'Shared mailbox access is requested through the service catalog and approved by the mailbox owner.',
     kb_cat_svc, kb_base, 'published', knowledge_id, false),
    ('9c000000-0000-0000-0000-000000000003', tenant, 'KB0001003', 'Mail gateway recovery',
     'Draft recovery steps for the mail gateway. Waiting for review.',
     kb_cat_inc, kb_base, 'review', knowledge_id, false);
  INSERT INTO kb_approval_workflows (id, tenant_id, knowledge_base_id, name, steps) VALUES
    ('9c000000-0000-0000-0000-000000000011', tenant, kb_base, 'Default knowledge review',
     jsonb_build_array(jsonb_build_object('step_order', 1, 'assignment_group_id', grp_sd)));
  INSERT INTO kb_article_approvals (article_id, tenant_id, step_order, assignment_group_id, status) VALUES
    ('9c000000-0000-0000-0000-000000000003', tenant, 1, grp_sd, 'pending');
  INSERT INTO kb_article_ratings (article_id, user_id, tenant_id, rating) VALUES
    ('9c000000-0000-0000-0000-000000000001', jane_id, tenant, 1);
  INSERT INTO knowledge_gaps (tenant_id, source, title, description, query, status, created_by) VALUES
    (tenant, 'search', 'Printer offline on floor 3', 'No article covers the floor 3 printers.', 'printer floor 3', 'open', fulfiller_id);
  INSERT INTO service_runbook_links (tenant_id, service_id, kb_article_id) VALUES
    (tenant, svc_vpn, '9c000000-0000-0000-0000-000000000001');
  UPDATE incidents SET knowledge_article_id = '9c000000-0000-0000-0000-000000000001'
   WHERE id = 'f1100000-0000-0000-0000-000000000010';
  INSERT INTO incident_kb_resolutions (incident_id, kb_id, resolved_by) VALUES
    ('f1100000-0000-0000-0000-000000000007', '9c000000-0000-0000-0000-000000000001', network_id);

  -- Problems
  INSERT INTO problems (
    id, tenant_id, number, title, description, priority, impact, urgency, status,
    symptoms, workaround, reported_by, assigned_to, assignment_group_id, affected_ci, sla_due_at
  ) VALUES (
    '9b000000-0000-0000-0000-000000000001', tenant, 'PRB0000001',
    'Recurring VPN disconnects', 'Multiple VPN incidents share the same sleep/reconnect failure.',
    'high', 'medium', 'high', 'known_error',
    'VPN drops after sleep or MFA timeout', 'Toggle the client and reconnect',
    network_id, network_id, grp_net, 'f6000000-0000-0000-0000-000000000002', now() + interval '4 days'
  );
  INSERT INTO problem_incidents (tenant_id, problem_id, incident_id, relationship_type) VALUES
    (tenant, '9b000000-0000-0000-0000-000000000001', inc_vpn, 'symptom_of'),
    (tenant, '9b000000-0000-0000-0000-000000000001', 'f1100000-0000-0000-0000-000000000010', 'caused_by'),
    (tenant, '9b000000-0000-0000-0000-000000000001', 'f1100000-0000-0000-0000-000000000011', 'related_to');
  INSERT INTO known_errors (tenant_id, problem_id, title, symptoms, workaround, root_cause, severity, kb_article_id) VALUES
    (tenant, '9b000000-0000-0000-0000-000000000001', 'VPN client sleep bug',
     'Tunnel drops after sleep and does not recover MFA', 'Reconnect the VPN client',
     'Client does not refresh the session token after sleep', 'high',
     '9c000000-0000-0000-0000-000000000001');
  INSERT INTO problem_tasks (id, tenant_id, problem_id, title, task_type, status, assigned_to, assignment_group_id) VALUES
    ('9b000000-0000-0000-0000-000000000011', tenant, '9b000000-0000-0000-0000-000000000001', 'Confirm client version spread', 'investigate', 'in_progress', network_id, grp_net);
  INSERT INTO problem_journal (tenant_id, problem_id, author_id, entry_type, content) VALUES
    (tenant, '9b000000-0000-0000-0000-000000000001', network_id, 'work_note', 'Linked three VPN incidents and published the workaround.');

  -- Changes, CAB, blackout, tasks
  UPDATE changes SET sla_due_at = now() + interval '5 days', related_incident_id = inc_sap
   WHERE id IN (chg_pending, chg_sap);
  INSERT INTO cab_meeting_changes (tenant_id, cab_meeting_id, change_id) VALUES
    (tenant, 'ab000000-0000-0000-0000-000000000001', chg_pending);
  INSERT INTO change_risk_answers (tenant_id, change_id, question_id, score, answer_text) VALUES
    (tenant, chg_pending, q1, 2, 'Reporting latency only'),
    (tenant, chg_pending, q2, 2, 'A few report users'),
    (tenant, chg_pending, q3, 2, 'Standard index DDL'),
    (tenant, chg_pending, q4, 1, 'Backout is drop index'),
    (tenant, chg_pending, q5, 2, 'After hours window');
  UPDATE changes SET risk_score = 2.4 WHERE id = chg_pending;
  INSERT INTO change_tasks (tenant_id, change_id, number, phase, title, status, sort_order, assignment_group_id, assigned_to) VALUES
    (tenant, chg_pending, 'CTASK0000001', 'assessment', 'Review index plan', 'open', 10, grp_dba, dba_id),
    (tenant, chg_sap, 'CTASK0000002', 'implementation', 'Rebuild SAP indexes', 'in_progress', 10, grp_dba, dba_id);
  INSERT INTO change_journal (tenant_id, change_id, author_id, entry_type, content) VALUES
    (tenant, chg_sap, dba_id, 'work_note', 'Index rebuild started inside the SAP maintenance window.');
  INSERT INTO change_blackouts (tenant_id, name, start_date, end_date, reason) VALUES
    (tenant, 'Year-end freeze', '2026-12-20', '2027-01-03', 'Finance close and holidays');
  INSERT INTO releases (id, tenant_id, number, title, status, release_type, owner_user_id, change_id, planned_start, planned_end) VALUES
    ('8b000000-0000-0000-0000-000000000001', tenant, 'REL0000902', 'Mail gateway 4.2.2', 'planned', 'minor', apps_id, NULL, now() + interval '10 days', now() + interval '10 days 2 hours');

  INSERT INTO improvements (id, tenant_id, number, title, description, status, source_type, major_incident_id, owner_user_id, created_by) VALUES
    ('8c000000-0000-0000-0000-000000000001', tenant, 'IMP0000001', 'Stock spare core supervisor',
     'Keep a spare supervisor module in Zurich after the LAN outage.', 'in_progress', 'manual',
     'f3000000-0000-0000-0000-000000000002', network_id, admin_id);
  INSERT INTO improvement_journal (tenant_id, improvement_id, author_id, content) VALUES
    (tenant, '8c000000-0000-0000-0000-000000000001', network_id, 'Spare ordered from the network vendor.');

  -- Catalog history: closed requests with completed tasks and valid forms
  INSERT INTO requests (id, tenant_id, number, requester_id, requested_for, service_item_id, form_data, status, priority, approved_by, approved_at, notes, provisioned_ci_id, provisioned_asset_id, created_at) VALUES
    ('7e100000-0000-0000-0000-000000000001', tenant, 'REQ0001001', jane_id, jane_id, item_laptop,
     '{"os_preference":"macOS","reason":"Replacement for the current engineering laptop","urgency":"Standard (2 weeks)"}'::jsonb,
     'fulfilled', 'medium', admin_id, now() - interval '20 days', 'Issued LAP-JANE',
     'f6000000-0000-0000-0000-000000000006', '9a000000-0000-0000-0000-000000000001', now() - interval '24 days'),
    ('7e100000-0000-0000-0000-000000000002', tenant, 'REQ0001002', finance_id, finance_id, item_sw,
     '{"software_name":"Power BI Desktop","version":"latest"}'::jsonb,
     'fulfilled', 'low', NULL, NULL, NULL, NULL, NULL, now() - interval '8 days'),
    ('7e100000-0000-0000-0000-000000000003', tenant, 'REQ0001003', hr_id, hr_id, item_acct,
     '{"employee_name":"Luca Meier","department":"Engineering","start_date":"2026-11-02","systems":["Email","Slack","GitHub"]}'::jsonb,
     'fulfilled', 'high', admin_id, now() - interval '12 days', NULL, NULL, NULL, now() - interval '14 days'),
    ('7e100000-0000-0000-0000-000000000004', tenant, 'REQ0001004', sales_id, sales_id, item_help,
     '{"issue_description":"Need a second monitor for the Geneva desk","asset_tag":""}'::jsonb,
     'cancelled', 'low', NULL, NULL, 'Requester bought a monitor locally', NULL, NULL, now() - interval '6 days'),
    ('7e100000-0000-0000-0000-000000000005', tenant, 'REQ0001005', jane_id, jane_id, item_group,
     jsonb_build_object('target_user_id', jane_id, 'target_group_name', 'Service Desk', 'reason', 'Shadowing the service desk this month'),
     'rejected', 'medium', admin_id, now() - interval '4 days', 'Shadowing is arranged outside the catalog', NULL, NULL, now() - interval '5 days');

  INSERT INTO request_tasks (id, tenant_id, number, request_id, catalog_task_id, task_order, name, task_type, status, assigned_to, assigned_group_id, started_at, completed_at, completed_by, outcome) VALUES
    ('7a000000-0000-0000-0000-000000000001', tenant, 'TASK0001001', '7e100000-0000-0000-0000-000000000001', NULL, 0, 'Manager Approval', 'approval', 'completed', admin_id, NULL, now() - interval '24 days', now() - interval '23 days', admin_id, 'approved'),
    ('7a000000-0000-0000-0000-000000000002', tenant, 'TASK0001002', '7e100000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000601', 1, 'Provision Laptop (Automated)', 'automated', 'completed', NULL, grp_sd, now() - interval '23 days', now() - interval '22 days', admin_id, NULL),
    ('7a000000-0000-0000-0000-000000000003', tenant, 'TASK0001003', '7e100000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000602', 2, 'IT Fulfillment Confirmation', 'manual', 'completed', fulfiller_id, grp_sd, now() - interval '22 days', now() - interval '20 days', fulfiller_id, NULL),
    ('7a000000-0000-0000-0000-000000000004', tenant, 'TASK0001004', '7e100000-0000-0000-0000-000000000002', 'd1000000-0000-0000-0000-000000000201', 1, 'Install requested software', 'manual', 'completed', apps_id, grp_app, now() - interval '8 days', now() - interval '7 days', apps_id, NULL),
    ('7a000000-0000-0000-0000-000000000005', tenant, 'TASK0001005', '7e100000-0000-0000-0000-000000000003', 'd1000000-0000-0000-0000-000000000301', 1, 'Manager Approval', 'approval', 'completed', admin_id, NULL, now() - interval '14 days', now() - interval '13 days', admin_id, 'approved'),
    ('7a000000-0000-0000-0000-000000000006', tenant, 'TASK0001006', '7e100000-0000-0000-0000-000000000003', 'd1000000-0000-0000-0000-000000000302', 2, 'Create accounts', 'manual', 'completed', fulfiller_id, grp_sd, now() - interval '13 days', now() - interval '12 days', fulfiller_id, NULL);

  -- Open workflow requests: submitted, no tasks, fulfillment starts after boot
  INSERT INTO requests (id, tenant_id, number, requester_id, requested_for, service_item_id, form_data, status, priority, notes, created_at) VALUES
    ('7e100000-0000-0000-0000-000000000011', tenant, 'REQ0001011', jane_id, jane_id, item_laptop,
     '{"os_preference":"Windows 11","reason":"New hire laptop for next week","urgency":"Expedited (1 week)"}'::jsonb,
     'submitted', 'high', 'Open laptop request for Temporal fulfillment', now() - interval '25 minutes'),
    ('7e100000-0000-0000-0000-000000000012', tenant, 'REQ0001012', sales_id, sales_id, item_group,
     jsonb_build_object('target_user_id', sales_id, 'target_group_name', 'Network Operations', 'reason', 'Need Network Operations queue access for Geneva incidents'),
     'submitted', 'medium', 'Open support-group request for Temporal fulfillment', now() - interval '15 minutes'),
    ('7e100000-0000-0000-0000-000000000013', tenant, 'REQ0001013', finance_id, finance_id, item_sw,
     '{"software_name":"Adobe Acrobat","version":"2024"}'::jsonb,
     'submitted', 'low', NULL, now() - interval '40 minutes');

  INSERT INTO record_links (tenant_id, source_type, source_id, target_type, target_id, link_type, created_by) VALUES
    (tenant, 'incident', inc_sap, 'change', chg_sap, 'related', apps_id),
    (tenant, 'problem', '9b000000-0000-0000-0000-000000000001', 'knowledge', '9c000000-0000-0000-0000-000000000001', 'related', network_id),
    (tenant, 'request', '7e100000-0000-0000-0000-000000000001', 'asset', '9a000000-0000-0000-0000-000000000001', 'related', admin_id);

  INSERT INTO notifications (tenant_id, user_id, type, title, body, entity_type, entity_id, is_read) VALUES
    (tenant, fulfiller_id, 'assignment', 'Incident INC0000901 assigned', 'Mailbox delivery delayed', 'incident', inc_mail, false),
    (tenant, jane_id, 'mention', 'Request REQ0001011 submitted', 'Your laptop request is waiting for fulfillment.', 'request', '7e100000-0000-0000-0000-000000000011', false),
    (tenant, admin_id, 'sla_warning', 'Major incident MI0000901 declared', 'Corporate mail outage is active.', 'major_incident', mi_mail, true);

  INSERT INTO email_templates (tenant_id, name, subject, body, locale) VALUES
    (tenant, 'Incident acknowledgement', 'We received {{number}}', 'The service desk is working on your incident.', 'en');
  INSERT INTO user_email_signatures (tenant_id, user_id, body) VALUES
    (tenant, fulfiller_id, 'Sam Support\nAcme IT Service Desk');
  INSERT INTO mailboxes (id, tenant_id, name, address, credential_slug, assignment_group_id, default_service_id, is_active) VALUES
    ('8d000000-0000-0000-0000-000000000001', tenant, 'Service Desk', 'servicedesk@acme.local', 'imap_demo', grp_sd, NULL, false);
  INSERT INTO inbound_email_rules (tenant_id, mailbox_id, name, action, match_subject_contains) VALUES
    (tenant, '8d000000-0000-0000-0000-000000000001', 'Create incident from mail', 'create_incident', NULL);

  INSERT INTO incident_templates (tenant_id, name, title, description, impact, urgency, category_id, service_id, assignment_group_id, opened_via) VALUES
    (tenant, 'VPN down', 'VPN unavailable', 'Caller cannot connect to VPN.', 'medium', 'high', cat_vpn, svc_vpn, grp_net, 'phone');
  INSERT INTO incident_assignment_rules (tenant_id, name, sort_order, condition_category_id, assignment_group_id) VALUES
    (tenant, 'VPN to Network Operations', 10, cat_vpn, grp_net);
  INSERT INTO incident_settings (tenant_id) VALUES (tenant);
  INSERT INTO major_incident_trigger_rules (tenant_id, name, condition_priority, action) VALUES
    (tenant, 'Propose major on P1', 1, 'propose');

  INSERT INTO report_definitions (tenant_id, name, description, is_shared, allowed_roles, created_by) VALUES
    (tenant, 'Open incidents by priority', 'Shared operations view of open incidents', true, ARRAY['fulfiller','admin'], admin_id);

  INSERT INTO events (tenant_id, source, fingerprint, severity, title, status, configuration_item_id) VALUES
    (tenant, 'alertmanager', 'web-prod-01-http', 'critical', 'HTTP 5xx on web-prod-01', 'firing', ci_web1);

  -- Temporal attach for open records
  INSERT INTO workflow_start_jobs (tenant_id, job_type, workflow_id, payload, status, attempt_count, max_attempts) VALUES
    (tenant, 'major_incident_workflow_start', 'major-incident-' || mi_mail, jsonb_build_object('majorIncidentId', mi_mail, 'title', 'Corporate mail outage'), 'pending', 0, 15),
    (tenant, 'knowledge_approval_start', 'kb-approval-9c000000-0000-0000-0000-000000000003',
      jsonb_build_object('articleId', '9c000000-0000-0000-0000-000000000003',
        'steps', jsonb_build_array(jsonb_build_object('step_order', 1, 'assignment_group_id', grp_sd))),
      'pending', 0, 15),
    (tenant, 'catalog_fulfillment_start', 'catalog-fulfillment-7e100000-0000-0000-0000-000000000011',
      jsonb_build_object('requestId', '7e100000-0000-0000-0000-000000000011', 'serviceItemId', item_laptop), 'pending', 0, 15),
    (tenant, 'catalog_fulfillment_start', 'catalog-fulfillment-7e100000-0000-0000-0000-000000000012',
      jsonb_build_object('requestId', '7e100000-0000-0000-0000-000000000012', 'serviceItemId', item_group), 'pending', 0, 15),
    (tenant, 'catalog_fulfillment_start', 'catalog-fulfillment-7e100000-0000-0000-0000-000000000013',
      jsonb_build_object('requestId', '7e100000-0000-0000-0000-000000000013', 'serviceItemId', item_sw), 'pending', 0, 15);

  INSERT INTO workflow_start_jobs (tenant_id, job_type, workflow_id, payload, status, attempt_count, max_attempts)
  SELECT tenant, 'incident_escalation_start', 'incident-escalation-' || i.id,
         jsonb_build_object(
           'incidentId', i.id::text,
           'priority', i.priority,
           'slaDueAt', to_char(i.sla_due_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
           'responseDueAt', CASE WHEN i.response_due_at IS NULL THEN NULL ELSE to_char(i.response_due_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END
         ),
         'pending', 0, 15
    FROM incidents i
   WHERE i.tenant_id = tenant
     AND i.status NOT IN ('resolved', 'closed', 'cancelled')
     AND (i.sla_due_at IS NOT NULL OR i.response_due_at IS NOT NULL);

  INSERT INTO workflow_start_jobs (tenant_id, job_type, workflow_id, payload, status, attempt_count, max_attempts)
  SELECT tenant, 'incident_autoclose_start', 'incident-autoclose-' || i.id,
         jsonb_build_object('incidentId', i.id, 'autoCloseAfterDays', 7),
         'pending', 0, 15
    FROM incidents i
   WHERE i.tenant_id = tenant AND i.status = 'resolved';
END;
$$;

-- ============================================================
-- Thin MSP slice
-- ============================================================
DO $$
DECLARE
  pw text := '$2b$10$WI5eBebgKFrYIXgHEKUdF.X7ogfJWMaDkLg7UUOb2paF8sUAjxf4y';
  rec record;
BEGIN
  INSERT INTO tenants (id, name, slug, status, host) VALUES
    ('c0000000-0000-0000-0000-000000000002', 'Globex Corporation', 'globex', 'active', 'globex.nova.local'),
    ('c0000000-0000-0000-0000-000000000003', 'Example Corp', 'examplecorp', 'active', 'examplecorp.nova.local'),
    ('c0000000-0000-0000-0000-000000000004', 'Sample LLC', 'sample', 'suspended', 'sample.nova.local');

  FOR rec IN
    SELECT * FROM (VALUES
      ('c0000000-0000-0000-0000-000000000002'::uuid, 'globex', 'Globex', 'c1000000-0000-0000-0000-000000000002'::uuid),
      ('c0000000-0000-0000-0000-000000000003'::uuid, 'examplecorp', 'Example Corp', 'c1000000-0000-0000-0000-000000000003'::uuid),
      ('c0000000-0000-0000-0000-000000000004'::uuid, 'sample', 'Sample LLC', 'c1000000-0000-0000-0000-000000000004'::uuid)
    ) AS t(tenant_id, slug, label, company_id)
  LOOP
    INSERT INTO roles (tenant_id, name, description) VALUES
      (rec.tenant_id, 'admin', 'Tenant administrator'),
      (rec.tenant_id, 'fulfiller', 'IT support agent'),
      (rec.tenant_id, 'user', 'Standard end user');
    INSERT INTO companies (id, tenant_id, name, code, city, country) VALUES
      (rec.company_id, rec.tenant_id, rec.label, upper(rec.slug), 'Zurich', 'Switzerland');
    INSERT INTO users (id, tenant_id, user_id, email, password_hash, display_name, first_name, last_name, company, department_id) VALUES
      (('c2000000-0000-0000-0000-' || right(rec.tenant_id::text, 12))::uuid, rec.tenant_id, 'ADM001', 'admin@' || rec.slug || '.local', pw, rec.label || ' Admin', rec.label, 'Admin', rec.company_id, NULL),
      (('c2100000-0000-0000-0000-' || right(rec.tenant_id::text, 12))::uuid, rec.tenant_id, 'FUL001', 'fulfiller@' || rec.slug || '.local', pw, rec.label || ' Agent', rec.label, 'Agent', rec.company_id, NULL),
      (('c2200000-0000-0000-0000-' || right(rec.tenant_id::text, 12))::uuid, rec.tenant_id, 'USR001', 'user@' || rec.slug || '.local', pw, rec.label || ' User', rec.label, 'User', rec.company_id, NULL);
    INSERT INTO user_roles (tenant_id, user_id, role_id)
    SELECT rec.tenant_id, u.id, r.id
      FROM users u
      JOIN roles r ON r.tenant_id = rec.tenant_id
     WHERE u.tenant_id = rec.tenant_id
       AND (
         (u.email LIKE 'admin@%' AND r.name = 'admin')
         OR (u.email LIKE 'fulfiller@%' AND r.name IN ('fulfiller', 'user'))
         OR (u.email LIKE 'user@%' AND r.name = 'user')
       );
    INSERT INTO assignment_groups (id, tenant_id, name, description, manager_id) VALUES
      (('c5000000-0000-0000-0000-' || right(rec.tenant_id::text, 12))::uuid, rec.tenant_id, 'Service Desk', rec.label || ' service desk',
       ('c2000000-0000-0000-0000-' || right(rec.tenant_id::text, 12))::uuid);
    INSERT INTO assignment_group_members (tenant_id, group_id, user_id) VALUES
      (rec.tenant_id, ('c5000000-0000-0000-0000-' || right(rec.tenant_id::text, 12))::uuid,
       ('c2100000-0000-0000-0000-' || right(rec.tenant_id::text, 12))::uuid);
    INSERT INTO services (id, tenant_id, name, description, assignment_group_id) VALUES
      (('c6000000-0000-0000-0000-' || right(rec.tenant_id::text, 12))::uuid, rec.tenant_id, 'Workplace IT', rec.label || ' workplace service',
       ('c5000000-0000-0000-0000-' || right(rec.tenant_id::text, 12))::uuid);
    INSERT INTO service_categories (id, tenant_id, name, description) VALUES
      (('c7000000-0000-0000-0000-' || right(rec.tenant_id::text, 12))::uuid, rec.tenant_id, 'General', 'General requests');
    INSERT INTO service_items (id, tenant_id, category_id, name, short_description, form_schema, sla_hours) VALUES
      (('c8000000-0000-0000-0000-' || right(rec.tenant_id::text, 12))::uuid, rec.tenant_id,
       ('c7000000-0000-0000-0000-' || right(rec.tenant_id::text, 12))::uuid,
       'General request', 'Ask ' || rec.label || ' IT for help',
       '{"fields":[{"name":"details","label":"Details","type":"textarea","required":true}]}'::jsonb, 24);
    INSERT INTO catalog_tasks (tenant_id, service_item_id, name, task_type, task_order, assigned_group_id) VALUES
      (rec.tenant_id, ('c8000000-0000-0000-0000-' || right(rec.tenant_id::text, 12))::uuid,
       'Fulfill request', 'manual', 1, ('c5000000-0000-0000-0000-' || right(rec.tenant_id::text, 12))::uuid);
    INSERT INTO sla_definitions (tenant_id, name, process_type, condition_priority, resolution_hours, response_hours) VALUES
      (rec.tenant_id, 'P3 Medium', 'incident', 3, 24, 4);
    INSERT INTO tenant_settings (tenant_id, key, value) VALUES
      (rec.tenant_id, 'app_name', rec.label || ' IT'),
      (rec.tenant_id, 'catalog_currency', 'CHF');
    INSERT INTO knowledge_bases (tenant_id, name, description) VALUES
      (rec.tenant_id, 'Knowledge', rec.label || ' knowledge base');
    INSERT INTO alert_definitions (tenant_id, name, severity, action, impact, urgency) VALUES
      (rec.tenant_id, 'Critical alert opens an incident', 'critical', 'incident', 'high', 'high');
    INSERT INTO notification_email_footers (tenant_id, name, is_default, is_active) VALUES
      (rec.tenant_id, 'IT Service Desk', true, true);
    INSERT INTO incidents (
      tenant_id, number, title, description, status, impact, urgency, priority,
      caller_id, assignment_group_id, service_id, company_id, opened_via, sla_due_at, response_due_at
    ) VALUES
      (rec.tenant_id, 'INC0001001', rec.label || ' laptop will not boot', 'Standard customer incident for the MSP demo.',
       'assigned', 'medium', 'medium', 3,
       ('c2200000-0000-0000-0000-' || right(rec.tenant_id::text, 12))::uuid,
       ('c5000000-0000-0000-0000-' || right(rec.tenant_id::text, 12))::uuid,
       ('c6000000-0000-0000-0000-' || right(rec.tenant_id::text, 12))::uuid,
       rec.company_id, 'ess', now() + interval '20 hours', now() + interval '3 hours');
    INSERT INTO requests (tenant_id, number, requester_id, service_item_id, form_data, status, priority) VALUES
      (rec.tenant_id, 'REQ0001001',
       ('c2200000-0000-0000-0000-' || right(rec.tenant_id::text, 12))::uuid,
       ('c8000000-0000-0000-0000-' || right(rec.tenant_id::text, 12))::uuid,
       '{"details":"Please set up a new starter laptop"}'::jsonb, 'submitted', 'medium');

    INSERT INTO workflow_start_jobs (tenant_id, job_type, workflow_id, payload, status, attempt_count, max_attempts)
    SELECT rec.tenant_id, 'catalog_fulfillment_start', 'catalog-fulfillment-' || r.id,
           jsonb_build_object('requestId', r.id::text, 'serviceItemId', r.service_item_id::text),
           'pending', 0, 15
      FROM requests r
     WHERE r.tenant_id = rec.tenant_id AND r.number = 'REQ0001001';

    INSERT INTO workflow_start_jobs (tenant_id, job_type, workflow_id, payload, status, attempt_count, max_attempts)
    SELECT rec.tenant_id, 'incident_escalation_start', 'incident-escalation-' || i.id,
           jsonb_build_object(
             'incidentId', i.id::text,
             'priority', i.priority,
             'slaDueAt', to_char(i.sla_due_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
             'responseDueAt', CASE WHEN i.response_due_at IS NULL THEN NULL ELSE to_char(i.response_due_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END
           ),
           'pending', 0, 15
      FROM incidents i
     WHERE i.tenant_id = rec.tenant_id
       AND i.number = 'INC0001001'
       AND i.status NOT IN ('resolved', 'closed', 'cancelled');
  END LOOP;
END;
$$;

-- Advance sequences past every seeded number, including MSP copies.
SELECT setval('incident_number_seq', GREATEST(1000, COALESCE((SELECT MAX(NULLIF(regexp_replace(number, '[^0-9]', '', 'g'), '')::bigint) FROM incidents), 1000)), true);
SELECT setval('request_number_seq', GREATEST(1000, COALESCE((SELECT MAX(NULLIF(regexp_replace(number, '[^0-9]', '', 'g'), '')::bigint) FROM requests), 1000)), true);
SELECT setval('task_number_seq', GREATEST(1000, COALESCE((SELECT MAX(NULLIF(regexp_replace(number, '[^0-9]', '', 'g'), '')::bigint) FROM request_tasks), 1000)), true);
SELECT setval('incident_task_number_seq', GREATEST(1000, COALESCE((SELECT MAX(NULLIF(regexp_replace(number, '[^0-9]', '', 'g'), '')::bigint) FROM incident_tasks), 1000)), true);
SELECT setval('change_number_seq', GREATEST(1, COALESCE((SELECT MAX(NULLIF(regexp_replace(number, '[^0-9]', '', 'g'), '')::bigint) FROM (SELECT number FROM changes UNION ALL SELECT number FROM releases) n), 1)), true);
SELECT setval('change_task_number_seq', GREATEST(1, COALESCE((SELECT MAX(NULLIF(regexp_replace(number, '[^0-9]', '', 'g'), '')::bigint) FROM change_tasks), 1)), true);
SELECT setval('problem_number_seq', GREATEST(1, COALESCE((SELECT MAX(NULLIF(regexp_replace(number, '[^0-9]', '', 'g'), '')::bigint) FROM problems), 1)), true);
SELECT setval('kb_number_seq', GREATEST(1000, COALESCE((SELECT MAX(NULLIF(regexp_replace(number, '[^0-9]', '', 'g'), '')::bigint) FROM knowledge_articles), 1000)), true);
SELECT setval('improvement_number_seq', GREATEST(1, COALESCE((SELECT MAX(NULLIF(regexp_replace(number, '[^0-9]', '', 'g'), '')::bigint) FROM improvements), 1)), true);
SELECT setval('major_incident_number_seq', GREATEST(1000, COALESCE((SELECT MAX(NULLIF(regexp_replace(number, '[^0-9]', '', 'g'), '')::bigint) FROM major_incidents), 1000)), true);
SELECT setval('alert_number_seq', GREATEST(1000, COALESCE((SELECT MAX(NULLIF(regexp_replace(number, '[^0-9]', '', 'g'), '')::bigint) FROM alerts), 1000)), true);
