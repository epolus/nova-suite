-- SPDX-License-Identifier: AGPL-3.0-only
-- Inbound email: Graph mailboxes, catalog requests, and request follow-up.

ALTER TABLE mailboxes DROP CONSTRAINT IF EXISTS mailboxes_protocol_check;
ALTER TABLE mailboxes
  ADD CONSTRAINT mailboxes_protocol_check
  CHECK (protocol IN ('imap', 'graph'));

ALTER TABLE mailboxes ADD COLUMN IF NOT EXISTS poll_cursor text;
ALTER TABLE mailboxes ADD COLUMN IF NOT EXISTS default_service_item_id uuid
  REFERENCES service_items(id) ON DELETE SET NULL;

ALTER TABLE inbound_email_rules DROP CONSTRAINT IF EXISTS inbound_email_rules_action_check;
ALTER TABLE inbound_email_rules
  ADD CONSTRAINT inbound_email_rules_action_check
  CHECK (action IN (
    'create_incident', 'update_incident',
    'create_request', 'update_request',
    'ignore'
  ));
ALTER TABLE inbound_email_rules ADD COLUMN IF NOT EXISTS service_item_id uuid
  REFERENCES service_items(id) ON DELETE SET NULL;

ALTER TABLE email_messages ADD COLUMN IF NOT EXISTS request_id uuid
  REFERENCES requests(id) ON DELETE SET NULL;
ALTER TABLE email_messages ADD COLUMN IF NOT EXISTS references_header text;

CREATE INDEX IF NOT EXISTS idx_email_messages_request
  ON email_messages(tenant_id, request_id)
  WHERE request_id IS NOT NULL;
