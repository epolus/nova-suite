-- SPDX-License-Identifier: AGPL-3.0-only
-- Localized notification templates and selectable email footers.

ALTER TABLE notification_rules
  ADD COLUMN IF NOT EXISTS email_footer_mode text NOT NULL DEFAULT 'tenant_default',
  ADD COLUMN IF NOT EXISTS email_footer_id uuid;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'notification_rules_email_footer_mode_check'
  ) THEN
    ALTER TABLE notification_rules
      ADD CONSTRAINT notification_rules_email_footer_mode_check
      CHECK (email_footer_mode IN ('tenant_default', 'none', 'specific'));
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS notification_email_footers (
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

CREATE UNIQUE INDEX IF NOT EXISTS uq_notification_email_footers_tenant_default
  ON notification_email_footers(tenant_id)
  WHERE is_default;

CREATE INDEX IF NOT EXISTS idx_notification_email_footers_tenant
  ON notification_email_footers(tenant_id, is_active, is_default);

DROP TRIGGER IF EXISTS trg_notification_email_footers_updated_at ON notification_email_footers;
CREATE TRIGGER trg_notification_email_footers_updated_at
  BEFORE UPDATE ON notification_email_footers
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TABLE IF NOT EXISTS notification_email_footer_templates (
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

CREATE INDEX IF NOT EXISTS idx_notification_email_footer_templates_lookup
  ON notification_email_footer_templates(tenant_id, footer_id, locale);

DROP TRIGGER IF EXISTS trg_notification_email_footer_templates_updated_at ON notification_email_footer_templates;
CREATE TRIGGER trg_notification_email_footer_templates_updated_at
  BEFORE UPDATE ON notification_email_footer_templates
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'notification_rules_email_footer_id_fkey'
  ) THEN
    ALTER TABLE notification_rules
      ADD CONSTRAINT notification_rules_email_footer_id_fkey
      FOREIGN KEY (email_footer_id) REFERENCES notification_email_footers(id) ON DELETE SET NULL;
  END IF;
END
$$;

ALTER TABLE notification_email_footers ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification_email_footers FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_notification_email_footers ON notification_email_footers;
CREATE POLICY tenant_isolation_notification_email_footers ON notification_email_footers
  FOR ALL USING (
    tenant_id = current_tenant_id()
    AND current_user_has_role('admin', 'fulfiller', 'system')
  )
  WITH CHECK (
    tenant_id = current_tenant_id()
    AND current_user_has_role('admin', 'fulfiller', 'system')
  );

ALTER TABLE notification_email_footer_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification_email_footer_templates FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_notification_email_footer_templates ON notification_email_footer_templates;
CREATE POLICY tenant_isolation_notification_email_footer_templates ON notification_email_footer_templates
  FOR ALL USING (
    tenant_id = current_tenant_id()
    AND current_user_has_role('admin', 'fulfiller', 'system')
  )
  WITH CHECK (
    tenant_id = current_tenant_id()
    AND current_user_has_role('admin', 'fulfiller', 'system')
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON notification_email_footers TO nova_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON notification_email_footer_templates TO nova_runtime;

-- Backfill localized templates only when the English seed text is unchanged.

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'de', 'Incident {incident_number} zugewiesen', '{incident_title} wurde Ihnen zugewiesen.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'incident.assigned'
  AND nr.recipient_type = 'assignee'
  AND en.title_template = 'Incident {incident_number} assigned'
  AND COALESCE(en.body_template, '') = '{incident_title} has been assigned to you.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'de-ch', 'Incident {incident_number} zugewiesen', '{incident_title} wurde Ihnen zugewiesen.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'incident.assigned'
  AND nr.recipient_type = 'assignee'
  AND en.title_template = 'Incident {incident_number} assigned'
  AND COALESCE(en.body_template, '') = '{incident_title} has been assigned to you.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'fr', 'Incident {incident_number} assigné', '{incident_title} vous a été assigné.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'incident.assigned'
  AND nr.recipient_type = 'assignee'
  AND en.title_template = 'Incident {incident_number} assigned'
  AND COALESCE(en.body_template, '') = '{incident_title} has been assigned to you.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'it', 'Incident {incident_number} assegnato', '{incident_title} ti è stato assegnato.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'incident.assigned'
  AND nr.recipient_type = 'assignee'
  AND en.title_template = 'Incident {incident_number} assigned'
  AND COALESCE(en.body_template, '') = '{incident_title} has been assigned to you.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'de', 'Ihr Incident {incident_number} ist jetzt zugewiesen', 'Ein Agent bearbeitet jetzt "{incident_title}".'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'incident.assigned'
  AND nr.recipient_type = 'caller'
  AND en.title_template = 'Your incident {incident_number} is now assigned'
  AND COALESCE(en.body_template, '') = 'An agent has started working on "{incident_title}".'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'de-ch', 'Ihr Incident {incident_number} ist jetzt zugewiesen', 'Ein Agent bearbeitet jetzt "{incident_title}".'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'incident.assigned'
  AND nr.recipient_type = 'caller'
  AND en.title_template = 'Your incident {incident_number} is now assigned'
  AND COALESCE(en.body_template, '') = 'An agent has started working on "{incident_title}".'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'fr', 'Votre incident {incident_number} est maintenant assigné', 'Un agent a commencé à traiter « {incident_title} ».'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'incident.assigned'
  AND nr.recipient_type = 'caller'
  AND en.title_template = 'Your incident {incident_number} is now assigned'
  AND COALESCE(en.body_template, '') = 'An agent has started working on "{incident_title}".'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'it', 'Il tuo incident {incident_number} è ora assegnato', 'Un agente ha iniziato a lavorare su "{incident_title}".'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'incident.assigned'
  AND nr.recipient_type = 'caller'
  AND en.title_template = 'Your incident {incident_number} is now assigned'
  AND COALESCE(en.body_template, '') = 'An agent has started working on "{incident_title}".'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'de', 'Incident {incident_number} gelöst', 'Ihr Incident "{incident_title}" wurde als gelöst markiert.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'incident.resolved'
  AND nr.recipient_type = 'caller'
  AND en.title_template = 'Incident {incident_number} resolved'
  AND COALESCE(en.body_template, '') = 'Your incident "{incident_title}" has been marked as resolved.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'de-ch', 'Incident {incident_number} gelöst', 'Ihr Incident "{incident_title}" wurde als gelöst markiert.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'incident.resolved'
  AND nr.recipient_type = 'caller'
  AND en.title_template = 'Incident {incident_number} resolved'
  AND COALESCE(en.body_template, '') = 'Your incident "{incident_title}" has been marked as resolved.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'fr', 'Incident {incident_number} résolu', 'Votre incident « {incident_title} » a été marqué comme résolu.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'incident.resolved'
  AND nr.recipient_type = 'caller'
  AND en.title_template = 'Incident {incident_number} resolved'
  AND COALESCE(en.body_template, '') = 'Your incident "{incident_title}" has been marked as resolved.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'it', 'Incident {incident_number} risolto', 'Il tuo incident "{incident_title}" è stato contrassegnato come risolto.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'incident.resolved'
  AND nr.recipient_type = 'caller'
  AND en.title_template = 'Incident {incident_number} resolved'
  AND COALESCE(en.body_template, '') = 'Your incident "{incident_title}" has been marked as resolved.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'de', 'Antrag {request_number} eingereicht', 'Ihr Antrag "{request_title}" wurde erfolgreich eingereicht.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'request.created'
  AND nr.recipient_type = 'requester'
  AND en.title_template = 'Request {request_number} submitted'
  AND COALESCE(en.body_template, '') = 'Your request "{request_title}" was submitted successfully.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'de-ch', 'Antrag {request_number} eingereicht', 'Ihr Antrag "{request_title}" wurde erfolgreich eingereicht.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'request.created'
  AND nr.recipient_type = 'requester'
  AND en.title_template = 'Request {request_number} submitted'
  AND COALESCE(en.body_template, '') = 'Your request "{request_title}" was submitted successfully.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'fr', 'Demande {request_number} soumise', 'Votre demande « {request_title} » a été soumise avec succès.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'request.created'
  AND nr.recipient_type = 'requester'
  AND en.title_template = 'Request {request_number} submitted'
  AND COALESCE(en.body_template, '') = 'Your request "{request_title}" was submitted successfully.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'it', 'Richiesta {request_number} inviata', 'La tua richiesta "{request_title}" è stata inviata correttamente.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'request.created'
  AND nr.recipient_type = 'requester'
  AND en.title_template = 'Request {request_number} submitted'
  AND COALESCE(en.body_template, '') = 'Your request "{request_title}" was submitted successfully.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'de', 'Antrag {request_number} genehmigt', 'Ihr Antrag "{request_title}" wurde genehmigt.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'request.approved'
  AND nr.recipient_type = 'requester'
  AND en.title_template = 'Request {request_number} approved'
  AND COALESCE(en.body_template, '') = 'Your request "{request_title}" has been approved.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'de-ch', 'Antrag {request_number} genehmigt', 'Ihr Antrag "{request_title}" wurde genehmigt.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'request.approved'
  AND nr.recipient_type = 'requester'
  AND en.title_template = 'Request {request_number} approved'
  AND COALESCE(en.body_template, '') = 'Your request "{request_title}" has been approved.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'fr', 'Demande {request_number} approuvée', 'Votre demande « {request_title} » a été approuvée.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'request.approved'
  AND nr.recipient_type = 'requester'
  AND en.title_template = 'Request {request_number} approved'
  AND COALESCE(en.body_template, '') = 'Your request "{request_title}" has been approved.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'it', 'Richiesta {request_number} approvata', 'La tua richiesta "{request_title}" è stata approvata.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'request.approved'
  AND nr.recipient_type = 'requester'
  AND en.title_template = 'Request {request_number} approved'
  AND COALESCE(en.body_template, '') = 'Your request "{request_title}" has been approved.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'de', 'Antrag {request_number} abgelehnt', 'Ihr Antrag "{request_title}" wurde abgelehnt.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'request.rejected'
  AND nr.recipient_type = 'requester'
  AND en.title_template = 'Request {request_number} rejected'
  AND COALESCE(en.body_template, '') = 'Your request "{request_title}" was rejected.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'de-ch', 'Antrag {request_number} abgelehnt', 'Ihr Antrag "{request_title}" wurde abgelehnt.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'request.rejected'
  AND nr.recipient_type = 'requester'
  AND en.title_template = 'Request {request_number} rejected'
  AND COALESCE(en.body_template, '') = 'Your request "{request_title}" was rejected.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'fr', 'Demande {request_number} refusée', 'Votre demande « {request_title} » a été refusée.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'request.rejected'
  AND nr.recipient_type = 'requester'
  AND en.title_template = 'Request {request_number} rejected'
  AND COALESCE(en.body_template, '') = 'Your request "{request_title}" was rejected.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'it', 'Richiesta {request_number} rifiutata', 'La tua richiesta "{request_title}" è stata rifiutata.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'request.rejected'
  AND nr.recipient_type = 'requester'
  AND en.title_template = 'Request {request_number} rejected'
  AND COALESCE(en.body_template, '') = 'Your request "{request_title}" was rejected.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'de', 'Antrag {request_number} erfüllt', 'Ihr Antrag "{request_title}" wurde erfüllt.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'request.fulfilled'
  AND nr.recipient_type = 'requester'
  AND en.title_template = 'Request {request_number} fulfilled'
  AND COALESCE(en.body_template, '') = 'Your request "{request_title}" has been fulfilled.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'de-ch', 'Antrag {request_number} erfüllt', 'Ihr Antrag "{request_title}" wurde erfüllt.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'request.fulfilled'
  AND nr.recipient_type = 'requester'
  AND en.title_template = 'Request {request_number} fulfilled'
  AND COALESCE(en.body_template, '') = 'Your request "{request_title}" has been fulfilled.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'fr', 'Demande {request_number} réalisée', 'Votre demande « {request_title} » a été réalisée.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'request.fulfilled'
  AND nr.recipient_type = 'requester'
  AND en.title_template = 'Request {request_number} fulfilled'
  AND COALESCE(en.body_template, '') = 'Your request "{request_title}" has been fulfilled.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'it', 'Richiesta {request_number} evasa', 'La tua richiesta "{request_title}" è stata evasa.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'request.fulfilled'
  AND nr.recipient_type = 'requester'
  AND en.title_template = 'Request {request_number} fulfilled'
  AND COALESCE(en.body_template, '') = 'Your request "{request_title}" has been fulfilled.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'de', 'Change {change_number} erstellt', '{change_title} wurde Ihnen zugewiesen.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'change.created'
  AND nr.recipient_type = 'assignee'
  AND en.title_template = 'Change {change_number} created'
  AND COALESCE(en.body_template, '') = '{change_title} has been assigned to you.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'de-ch', 'Change {change_number} erstellt', '{change_title} wurde Ihnen zugewiesen.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'change.created'
  AND nr.recipient_type = 'assignee'
  AND en.title_template = 'Change {change_number} created'
  AND COALESCE(en.body_template, '') = '{change_title} has been assigned to you.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'fr', 'Changement {change_number} créé', '{change_title} vous a été assigné.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'change.created'
  AND nr.recipient_type = 'assignee'
  AND en.title_template = 'Change {change_number} created'
  AND COALESCE(en.body_template, '') = '{change_title} has been assigned to you.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'it', 'Change {change_number} creato', '{change_title} ti è stato assegnato.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'change.created'
  AND nr.recipient_type = 'assignee'
  AND en.title_template = 'Change {change_number} created'
  AND COALESCE(en.body_template, '') = '{change_title} has been assigned to you.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'de', 'Change {change_number} wartet auf Genehmigung', '{change_title} wartet auf Genehmigung.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'change.pending_approval'
  AND nr.recipient_type = 'assignment_group_members'
  AND en.title_template = 'Change {change_number} pending approval'
  AND COALESCE(en.body_template, '') = '{change_title} is waiting for approval.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'de-ch', 'Change {change_number} wartet auf Genehmigung', '{change_title} wartet auf Genehmigung.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'change.pending_approval'
  AND nr.recipient_type = 'assignment_group_members'
  AND en.title_template = 'Change {change_number} pending approval'
  AND COALESCE(en.body_template, '') = '{change_title} is waiting for approval.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'fr', 'Changement {change_number} en attente d’approbation', '{change_title} attend une approbation.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'change.pending_approval'
  AND nr.recipient_type = 'assignment_group_members'
  AND en.title_template = 'Change {change_number} pending approval'
  AND COALESCE(en.body_template, '') = '{change_title} is waiting for approval.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'it', 'Change {change_number} in attesa di approvazione', '{change_title} è in attesa di approvazione.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'change.pending_approval'
  AND nr.recipient_type = 'assignment_group_members'
  AND en.title_template = 'Change {change_number} pending approval'
  AND COALESCE(en.body_template, '') = '{change_title} is waiting for approval.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'de', 'Change {change_number} genehmigt', 'Ihr Change "{change_title}" wurde genehmigt.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'change.approved'
  AND nr.recipient_type = 'requested_by'
  AND en.title_template = 'Change {change_number} approved'
  AND COALESCE(en.body_template, '') = 'Your change "{change_title}" has been approved.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'de-ch', 'Change {change_number} genehmigt', 'Ihr Change "{change_title}" wurde genehmigt.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'change.approved'
  AND nr.recipient_type = 'requested_by'
  AND en.title_template = 'Change {change_number} approved'
  AND COALESCE(en.body_template, '') = 'Your change "{change_title}" has been approved.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'fr', 'Changement {change_number} approuvé', 'Votre changement « {change_title} » a été approuvé.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'change.approved'
  AND nr.recipient_type = 'requested_by'
  AND en.title_template = 'Change {change_number} approved'
  AND COALESCE(en.body_template, '') = 'Your change "{change_title}" has been approved.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'it', 'Change {change_number} approvato', 'Il tuo change "{change_title}" è stato approvato.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'change.approved'
  AND nr.recipient_type = 'requested_by'
  AND en.title_template = 'Change {change_number} approved'
  AND COALESCE(en.body_template, '') = 'Your change "{change_title}" has been approved.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'de', 'Problem {problem_number} zugewiesen', '{problem_title} wurde Ihnen zugewiesen.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'problem.assigned'
  AND nr.recipient_type = 'assignee'
  AND en.title_template = 'Problem {problem_number} assigned'
  AND COALESCE(en.body_template, '') = '{problem_title} has been assigned to you.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'de-ch', 'Problem {problem_number} zugewiesen', '{problem_title} wurde Ihnen zugewiesen.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'problem.assigned'
  AND nr.recipient_type = 'assignee'
  AND en.title_template = 'Problem {problem_number} assigned'
  AND COALESCE(en.body_template, '') = '{problem_title} has been assigned to you.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'fr', 'Problème {problem_number} assigné', '{problem_title} vous a été assigné.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'problem.assigned'
  AND nr.recipient_type = 'assignee'
  AND en.title_template = 'Problem {problem_number} assigned'
  AND COALESCE(en.body_template, '') = '{problem_title} has been assigned to you.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'it', 'Problem {problem_number} assegnato', '{problem_title} ti è stato assegnato.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'problem.assigned'
  AND nr.recipient_type = 'assignee'
  AND en.title_template = 'Problem {problem_number} assigned'
  AND COALESCE(en.body_template, '') = '{problem_title} has been assigned to you.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'de', 'Problem {problem_number} gelöst', '"{problem_title}" wurde als gelöst markiert.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'problem.resolved'
  AND nr.recipient_type = 'reported_by'
  AND en.title_template = 'Problem {problem_number} resolved'
  AND COALESCE(en.body_template, '') = '"{problem_title}" has been marked as resolved.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'de-ch', 'Problem {problem_number} gelöst', '"{problem_title}" wurde als gelöst markiert.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'problem.resolved'
  AND nr.recipient_type = 'reported_by'
  AND en.title_template = 'Problem {problem_number} resolved'
  AND COALESCE(en.body_template, '') = '"{problem_title}" has been marked as resolved.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'fr', 'Problème {problem_number} résolu', '« {problem_title} » a été marqué comme résolu.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'problem.resolved'
  AND nr.recipient_type = 'reported_by'
  AND en.title_template = 'Problem {problem_number} resolved'
  AND COALESCE(en.body_template, '') = '"{problem_title}" has been marked as resolved.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'it', 'Problem {problem_number} risolto', '"{problem_title}" è stato contrassegnato come risolto.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'problem.resolved'
  AND nr.recipient_type = 'reported_by'
  AND en.title_template = 'Problem {problem_number} resolved'
  AND COALESCE(en.body_template, '') = '"{problem_title}" has been marked as resolved.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'de', 'Artikel {knowledge_number} zur Prüfung eingereicht', '{knowledge_title} wartet auf Prüfung.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'knowledge.submitted_for_review'
  AND nr.recipient_type = 'assignment_group_members'
  AND en.title_template = 'Article {knowledge_number} submitted for review'
  AND COALESCE(en.body_template, '') = '{knowledge_title} is awaiting review.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'de-ch', 'Artikel {knowledge_number} zur Prüfung eingereicht', '{knowledge_title} wartet auf Prüfung.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'knowledge.submitted_for_review'
  AND nr.recipient_type = 'assignment_group_members'
  AND en.title_template = 'Article {knowledge_number} submitted for review'
  AND COALESCE(en.body_template, '') = '{knowledge_title} is awaiting review.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'fr', 'Article {knowledge_number} soumis pour relecture', '{knowledge_title} attend une relecture.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'knowledge.submitted_for_review'
  AND nr.recipient_type = 'assignment_group_members'
  AND en.title_template = 'Article {knowledge_number} submitted for review'
  AND COALESCE(en.body_template, '') = '{knowledge_title} is awaiting review.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'it', 'Articolo {knowledge_number} inviato in revisione', '{knowledge_title} è in attesa di revisione.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'knowledge.submitted_for_review'
  AND nr.recipient_type = 'assignment_group_members'
  AND en.title_template = 'Article {knowledge_number} submitted for review'
  AND COALESCE(en.body_template, '') = '{knowledge_title} is awaiting review.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'de', 'Artikel {knowledge_number} veröffentlicht', 'Ihr Artikel "{knowledge_title}" wurde veröffentlicht.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'knowledge.published'
  AND nr.recipient_type = 'author'
  AND en.title_template = 'Article {knowledge_number} published'
  AND COALESCE(en.body_template, '') = 'Your article "{knowledge_title}" has been published.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'de-ch', 'Artikel {knowledge_number} veröffentlicht', 'Ihr Artikel "{knowledge_title}" wurde veröffentlicht.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'knowledge.published'
  AND nr.recipient_type = 'author'
  AND en.title_template = 'Article {knowledge_number} published'
  AND COALESCE(en.body_template, '') = 'Your article "{knowledge_title}" has been published.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'fr', 'Article {knowledge_number} publié', 'Votre article « {knowledge_title} » a été publié.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'knowledge.published'
  AND nr.recipient_type = 'author'
  AND en.title_template = 'Article {knowledge_number} published'
  AND COALESCE(en.body_template, '') = 'Your article "{knowledge_title}" has been published.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'it', 'Articolo {knowledge_number} pubblicato', 'Il tuo articolo "{knowledge_title}" è stato pubblicato.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'knowledge.published'
  AND nr.recipient_type = 'author'
  AND en.title_template = 'Article {knowledge_number} published'
  AND COALESCE(en.body_template, '') = 'Your article "{knowledge_title}" has been published.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'de', 'Artikel {knowledge_number} abgelehnt', 'Ihr Artikel "{knowledge_title}" wurde abgelehnt.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'knowledge.rejected'
  AND nr.recipient_type = 'author'
  AND en.title_template = 'Article {knowledge_number} rejected'
  AND COALESCE(en.body_template, '') = 'Your article "{knowledge_title}" was rejected.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'de-ch', 'Artikel {knowledge_number} abgelehnt', 'Ihr Artikel "{knowledge_title}" wurde abgelehnt.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'knowledge.rejected'
  AND nr.recipient_type = 'author'
  AND en.title_template = 'Article {knowledge_number} rejected'
  AND COALESCE(en.body_template, '') = 'Your article "{knowledge_title}" was rejected.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'fr', 'Article {knowledge_number} refusé', 'Votre article « {knowledge_title} » a été refusé.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'knowledge.rejected'
  AND nr.recipient_type = 'author'
  AND en.title_template = 'Article {knowledge_number} rejected'
  AND COALESCE(en.body_template, '') = 'Your article "{knowledge_title}" was rejected.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'it', 'Articolo {knowledge_number} rifiutato', 'Il tuo articolo "{knowledge_title}" è stato rifiutato.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'knowledge.rejected'
  AND nr.recipient_type = 'author'
  AND en.title_template = 'Article {knowledge_number} rejected'
  AND COALESCE(en.body_template, '') = 'Your article "{knowledge_title}" was rejected.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'de', 'Major Incident {major_incident_number} wartet auf Annahme', 'Eine Hochstufung wartet: {major_incident_number} — "{major_incident_title}". Bitte in Major Incidents annehmen.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'major_incident.promotion_requested'
  AND nr.recipient_type = 'role_major_incident_manager'
  AND en.title_template = 'Major incident {major_incident_number} pending acceptance'
  AND COALESCE(en.body_template, '') = 'A promotion is waiting: {major_incident_number} — "{major_incident_title}". Accept it in Major incidents.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'de-ch', 'Major Incident {major_incident_number} wartet auf Annahme', 'Eine Hochstufung wartet: {major_incident_number} — "{major_incident_title}". Bitte in Major Incidents annehmen.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'major_incident.promotion_requested'
  AND nr.recipient_type = 'role_major_incident_manager'
  AND en.title_template = 'Major incident {major_incident_number} pending acceptance'
  AND COALESCE(en.body_template, '') = 'A promotion is waiting: {major_incident_number} — "{major_incident_title}". Accept it in Major incidents.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'fr', 'Incident majeur {major_incident_number} en attente d’acceptation', 'Une promotion est en attente : {major_incident_number} — « {major_incident_title} ». Acceptez-la dans Incidents majeurs.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'major_incident.promotion_requested'
  AND nr.recipient_type = 'role_major_incident_manager'
  AND en.title_template = 'Major incident {major_incident_number} pending acceptance'
  AND COALESCE(en.body_template, '') = 'A promotion is waiting: {major_incident_number} — "{major_incident_title}". Accept it in Major incidents.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'it', 'Major incident {major_incident_number} in attesa di accettazione', 'Una promozione è in attesa: {major_incident_number} — "{major_incident_title}". Accettala in Major incident.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'major_incident.promotion_requested'
  AND nr.recipient_type = 'role_major_incident_manager'
  AND en.title_template = 'Major incident {major_incident_number} pending acceptance'
  AND COALESCE(en.body_template, '') = 'A promotion is waiting: {major_incident_number} — "{major_incident_title}". Accept it in Major incidents.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'de', 'Major Incident {major_incident_number} angenommen', '{major_incident_number} — "{major_incident_title}" ist jetzt ein aktiver Major Incident.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'major_incident.accepted'
  AND nr.recipient_type = 'role_fulfiller'
  AND en.title_template = 'Major incident {major_incident_number} accepted'
  AND COALESCE(en.body_template, '') = '{major_incident_number} — "{major_incident_title}" is now an active major incident.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'de-ch', 'Major Incident {major_incident_number} angenommen', '{major_incident_number} — "{major_incident_title}" ist jetzt ein aktiver Major Incident.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'major_incident.accepted'
  AND nr.recipient_type = 'role_fulfiller'
  AND en.title_template = 'Major incident {major_incident_number} accepted'
  AND COALESCE(en.body_template, '') = '{major_incident_number} — "{major_incident_title}" is now an active major incident.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'fr', 'Incident majeur {major_incident_number} accepté', '{major_incident_number} — « {major_incident_title} » est maintenant un incident majeur actif.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'major_incident.accepted'
  AND nr.recipient_type = 'role_fulfiller'
  AND en.title_template = 'Major incident {major_incident_number} accepted'
  AND COALESCE(en.body_template, '') = '{major_incident_number} — "{major_incident_title}" is now an active major incident.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'it', 'Major incident {major_incident_number} accettato', '{major_incident_number} — "{major_incident_title}" è ora un major incident attivo.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'major_incident.accepted'
  AND nr.recipient_type = 'role_fulfiller'
  AND en.title_template = 'Major incident {major_incident_number} accepted'
  AND COALESCE(en.body_template, '') = '{major_incident_number} — "{major_incident_title}" is now an active major incident.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'de', '{major_incident_number}: Lösung angefordert', '{major_incident_number} — "{major_incident_title}": Lösung wurde angefordert (Überwachung / Abschluss).'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'major_incident.resolve_requested'
  AND nr.recipient_type = 'role_major_incident_manager'
  AND en.title_template = '{major_incident_number}: resolve requested'
  AND COALESCE(en.body_template, '') = '{major_incident_number} — "{major_incident_title}": resolve was requested (monitoring / closure).'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'de-ch', '{major_incident_number}: Lösung angefordert', '{major_incident_number} — "{major_incident_title}": Lösung wurde angefordert (Überwachung / Abschluss).'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'major_incident.resolve_requested'
  AND nr.recipient_type = 'role_major_incident_manager'
  AND en.title_template = '{major_incident_number}: resolve requested'
  AND COALESCE(en.body_template, '') = '{major_incident_number} — "{major_incident_title}": resolve was requested (monitoring / closure).'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'fr', '{major_incident_number} : résolution demandée', '{major_incident_number} — « {major_incident_title} » : la résolution a été demandée (suivi / clôture).'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'major_incident.resolve_requested'
  AND nr.recipient_type = 'role_major_incident_manager'
  AND en.title_template = '{major_incident_number}: resolve requested'
  AND COALESCE(en.body_template, '') = '{major_incident_number} — "{major_incident_title}": resolve was requested (monitoring / closure).'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'it', '{major_incident_number}: risoluzione richiesta', '{major_incident_number} — "{major_incident_title}": è stata richiesta la risoluzione (monitoraggio / chiusura).'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'major_incident.resolve_requested'
  AND nr.recipient_type = 'role_major_incident_manager'
  AND en.title_template = '{major_incident_number}: resolve requested'
  AND COALESCE(en.body_template, '') = '{major_incident_number} — "{major_incident_title}": resolve was requested (monitoring / closure).'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'de', '{major_incident_number}: Stakeholder-Update', '{major_incident_number} — "{major_incident_title}": ein neues Stakeholder-Update wurde veröffentlicht.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'major_incident.stakeholder_update'
  AND nr.recipient_type = 'role_major_incident_manager'
  AND en.title_template = '{major_incident_number}: stakeholder update'
  AND COALESCE(en.body_template, '') = '{major_incident_number} — "{major_incident_title}": a new stakeholder update was posted.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'de-ch', '{major_incident_number}: Stakeholder-Update', '{major_incident_number} — "{major_incident_title}": ein neues Stakeholder-Update wurde veröffentlicht.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'major_incident.stakeholder_update'
  AND nr.recipient_type = 'role_major_incident_manager'
  AND en.title_template = '{major_incident_number}: stakeholder update'
  AND COALESCE(en.body_template, '') = '{major_incident_number} — "{major_incident_title}": a new stakeholder update was posted.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'fr', '{major_incident_number} : mise à jour des parties prenantes', '{major_incident_number} — « {major_incident_title} » : une nouvelle mise à jour a été publiée.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'major_incident.stakeholder_update'
  AND nr.recipient_type = 'role_major_incident_manager'
  AND en.title_template = '{major_incident_number}: stakeholder update'
  AND COALESCE(en.body_template, '') = '{major_incident_number} — "{major_incident_title}": a new stakeholder update was posted.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'it', '{major_incident_number}: aggiornamento stakeholder', '{major_incident_number} — "{major_incident_title}": è stato pubblicato un nuovo aggiornamento per gli stakeholder.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'major_incident.stakeholder_update'
  AND nr.recipient_type = 'role_major_incident_manager'
  AND en.title_template = '{major_incident_number}: stakeholder update'
  AND COALESCE(en.body_template, '') = '{major_incident_number} — "{major_incident_title}": a new stakeholder update was posted.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'de', 'Major Incident {major_incident_number} eröffnet', '{major_incident_number} — "{major_incident_title}" wurde als Major Incident deklariert.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'major_incident.declared'
  AND nr.recipient_type = 'role_major_incident_manager'
  AND en.title_template = 'Major incident {major_incident_number} opened'
  AND COALESCE(en.body_template, '') = '{major_incident_number} — "{major_incident_title}" was declared as a major incident.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'de-ch', 'Major Incident {major_incident_number} eröffnet', '{major_incident_number} — "{major_incident_title}" wurde als Major Incident deklariert.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'major_incident.declared'
  AND nr.recipient_type = 'role_major_incident_manager'
  AND en.title_template = 'Major incident {major_incident_number} opened'
  AND COALESCE(en.body_template, '') = '{major_incident_number} — "{major_incident_title}" was declared as a major incident.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'fr', 'Incident majeur {major_incident_number} ouvert', '{major_incident_number} — « {major_incident_title} » a été déclaré comme incident majeur.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'major_incident.declared'
  AND nr.recipient_type = 'role_major_incident_manager'
  AND en.title_template = 'Major incident {major_incident_number} opened'
  AND COALESCE(en.body_template, '') = '{major_incident_number} — "{major_incident_title}" was declared as a major incident.'
ON CONFLICT (tenant_id, notification_rule_id, locale) DO NOTHING;

INSERT INTO notification_rule_templates (
  tenant_id, notification_rule_id, locale, title_template, body_template
)
SELECT nr.tenant_id, nr.id, 'it', 'Major incident {major_incident_number} aperto', '{major_incident_number} — "{major_incident_title}" è stato dichiarato major incident.'
FROM notification_rules nr
JOIN notification_rule_templates en
  ON en.notification_rule_id = nr.id
 AND en.tenant_id = nr.tenant_id
 AND en.locale = 'en'
WHERE nr.trigger_key = 'major_incident.declared'
  AND nr.recipient_type = 'role_major_incident_manager'
  AND en.title_template = 'Major incident {major_incident_number} opened'
  AND COALESCE(en.body_template, '') = '{major_incident_number} — "{major_incident_title}" was declared as a major incident.'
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
WHERE f.name = 'IT Service Desk'
ON CONFLICT (tenant_id, footer_id, locale) DO NOTHING;
