-- SPDX-License-Identifier: AGPL-3.0-only
-- Migration v00.01.51: Reliability & Query Performance Indexes
-- Adds missing tenant-scoped B-tree indexes on hot list/filter columns and
-- GIN pg_trgm indexes powering global search across incidents, CIs, and catalog items.

-- Incidents: caller scoping (ESS) + chronological listing + global trigram search
CREATE INDEX IF NOT EXISTS idx_incidents_tenant_caller
  ON incidents(tenant_id, caller_id);
CREATE INDEX IF NOT EXISTS idx_incidents_tenant_created
  ON incidents(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_incidents_number_trgm
  ON incidents USING gin (number gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_incidents_title_trgm
  ON incidents USING gin (title gin_trgm_ops);

-- Requests & Request Tasks: My Tasks / Group Tasks queues and requester scoping
CREATE INDEX IF NOT EXISTS idx_requests_tenant_requested_for
  ON requests(tenant_id, requested_for);
CREATE INDEX IF NOT EXISTS idx_requests_tenant_created
  ON requests(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_request_tasks_tenant_assigned_status
  ON request_tasks(tenant_id, assigned_to, status);
CREATE INDEX IF NOT EXISTS idx_request_tasks_tenant_group_status
  ON request_tasks(tenant_id, assigned_group_id, status);

-- CMDB Configuration Items: manager scoping + global trigram search
CREATE INDEX IF NOT EXISTS idx_ci_tenant_managed_by
  ON configuration_items(tenant_id, managed_by);
CREATE INDEX IF NOT EXISTS idx_ci_name_trgm
  ON configuration_items USING gin (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_ci_display_name_trgm
  ON configuration_items USING gin (display_name gin_trgm_ops);

-- ITAM Assets: owner and linked CI lookups
CREATE INDEX IF NOT EXISTS idx_assets_tenant_owner
  ON assets(tenant_id, owner_user_id);
CREATE INDEX IF NOT EXISTS idx_assets_tenant_linked_ci
  ON assets(tenant_id, linked_ci_id);

-- Audit Events: actor history and entity audit trail lookups
CREATE INDEX IF NOT EXISTS idx_audit_events_tenant_actor_created
  ON audit_events(tenant_id, actor_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_events_tenant_entity
  ON audit_events(tenant_id, entity_type, entity_id);

-- Service Catalog: global trigram search on items and categories
CREATE INDEX IF NOT EXISTS idx_service_items_name_trgm
  ON service_items USING gin (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_service_items_short_desc_trgm
  ON service_items USING gin (short_description gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_service_categories_name_trgm
  ON service_categories USING gin (name gin_trgm_ops);

-- Workflow Start Queue: partial index for dispatcher polling
CREATE INDEX IF NOT EXISTS idx_workflow_start_jobs_dispatch_ready
  ON workflow_start_jobs(status, next_attempt_at)
  WHERE status IN ('pending', 'processing');
