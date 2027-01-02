# LDAP, Active Directory, and MFA

Nova Suite can sign users in against an LDAP or Active Directory server and can require a TOTP authenticator code after the first factor.

Schema `v00.01.68` or later is required. On an older database, apply `infra/postgres/migrations/v00.01.68__ldap_mfa.sql` and set `DB_SCHEMA_VERSION` to `v00.01.68`.

## LDAP / Active Directory

Tenant admins configure the directory under **Admin → LDAP and MFA** (`/admin/ldap`).

| Field | Purpose |
| --- | --- |
| LDAP URL | `ldap://` or `ldaps://` host and port |
| StartTLS | Upgrade a plain `ldap://` connection |
| Bind DN / password | Service account used to search for the user. Leave the password blank to keep the stored value. |
| Base DN | Search root |
| User filter | Default matches `mail`, `userPrincipalName`, or `sAMAccountName`. `{{email}}` and `{{username}}` are substituted and escaped. |
| Auto-provision | Create a local user with `source=ldap` on the first successful bind |

Local accounts (`source=manual`) still sign in with their Nova password, even when LDAP is enabled. Directory accounts sign in with the LDAP password.

Internal directory hosts are blocked by default. Add the hostname or IP to `NOVA_PRIVATE_HOST_ALLOWLIST` on **nova-engine**.

**Test connection** binds and searches the base DN. **Sync users** upserts directory entries that have an email address.

The bind password is encrypted with `CREDENTIALS_MASTER_KEY`.

## Multi-factor authentication

Users enroll an authenticator from **Profile → Settings**. Setup shows a QR code for the authenticator app, plus the secret for manual entry. Sign-in then asks for a 6-digit TOTP code or a one-time recovery code.

Admins can require MFA for every user in the tenant. A user who has not enrolled is forced through setup at the next sign-in. MFA applies after password, LDAP, and SSO.

`CREDENTIALS_MASTER_KEY` must be set (minimum 16 characters) before MFA secrets can be stored.
