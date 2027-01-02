-- SPDX-License-Identifier: AGPL-3.0-only
-- Reporting: downloadable export formats and scheduled report runs.

ALTER TABLE report_definitions
  ADD COLUMN IF NOT EXISTS schedule_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS schedule_cron text NOT NULL DEFAULT '0 6 * * *',
  ADD COLUMN IF NOT EXISTS schedule_format text NOT NULL DEFAULT 'csv',
  ADD COLUMN IF NOT EXISTS schedule_email text;

ALTER TABLE report_definitions DROP CONSTRAINT IF EXISTS report_definitions_schedule_format_check;
ALTER TABLE report_definitions
  ADD CONSTRAINT report_definitions_schedule_format_check
  CHECK (schedule_format IN ('csv', 'pdf'));

ALTER TABLE report_exports
  ADD COLUMN IF NOT EXISTS format text NOT NULL DEFAULT 'json',
  ADD COLUMN IF NOT EXISTS filename text;

ALTER TABLE report_exports DROP CONSTRAINT IF EXISTS report_exports_format_check;
ALTER TABLE report_exports
  ADD CONSTRAINT report_exports_format_check
  CHECK (format IN ('json', 'csv', 'pdf'));

ALTER TABLE workflow_start_jobs DROP CONSTRAINT IF EXISTS workflow_start_jobs_job_type_check;
ALTER TABLE workflow_start_jobs
  ADD CONSTRAINT workflow_start_jobs_job_type_check
  CHECK (job_type IN (
    'catalog_fulfillment_start',
    'notification_dispatch_start',
    'incident_escalation_start',
    'incident_autoclose_start',
    'datasource_schedule_start',
    'knowledge_approval_start',
    'major_incident_workflow_start',
    'report_schedule_start'
  ));
