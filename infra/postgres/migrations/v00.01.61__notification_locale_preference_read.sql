-- SPDX-License-Identifier: AGPL-3.0-only
-- Notification dispatch reads each recipient's ui:locale preference.
-- The existing policy only exposes a user's own preference rows.

DROP POLICY IF EXISTS user_preferences_locale_dispatch_read ON user_preferences;
CREATE POLICY user_preferences_locale_dispatch_read ON user_preferences
  FOR SELECT
  USING (
    tenant_id = current_tenant_id()
    AND scope = 'ui:locale'
    AND (
      user_id = current_user_id()
      OR is_system_worker()
      OR current_user_has_role('admin', 'fulfiller', 'system')
    )
  );
