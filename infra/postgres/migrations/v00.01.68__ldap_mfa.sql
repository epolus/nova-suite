-- SPDX-License-Identifier: AGPL-3.0-only
-- LDAP / Active Directory sign-in and TOTP multi-factor authentication.

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_source_check;
ALTER TABLE users
  ADD CONSTRAINT users_source_check
  CHECK (source IN ('manual', 'sso', 'import', 'datasource', 'ldap'));

ALTER TABLE users ADD COLUMN IF NOT EXISTS ldap_dn text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_secret_enc bytea;
ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_pending_secret_enc bytea;
ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_recovery_hashes text[] NOT NULL DEFAULT '{}';
ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_enrolled_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS uq_users_tenant_ldap_dn
  ON users (tenant_id, ldap_dn)
  WHERE ldap_dn IS NOT NULL;

ALTER TABLE user_sessions DROP CONSTRAINT IF EXISTS user_sessions_auth_method_check;
ALTER TABLE user_sessions
  ADD CONSTRAINT user_sessions_auth_method_check
  CHECK (auth_method IN ('password', 'sso', 'ldap'));

ALTER TABLE tenant_provider_settings DROP CONSTRAINT IF EXISTS tenant_provider_settings_kind_check;
ALTER TABLE tenant_provider_settings
  ADD CONSTRAINT tenant_provider_settings_kind_check
  CHECK (kind IN ('oidc', 'smtp', 'ai', 'ldap'));
