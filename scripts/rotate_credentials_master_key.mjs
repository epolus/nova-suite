#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// Re-encrypt tenant credentials, data-source secrets, LDAP bind passwords, and TOTP secrets
// from OLD_CREDENTIALS_MASTER_KEY to CREDENTIALS_MASTER_KEY.
// Run this before restarting API and worker processes with the new key.

import pg from 'pg';

const oldKey = process.env.OLD_CREDENTIALS_MASTER_KEY || '';
const newKey = process.env.CREDENTIALS_MASTER_KEY || '';

if (oldKey.length < 16 || newKey.length < 16) {
  console.error('OLD_CREDENTIALS_MASTER_KEY and CREDENTIALS_MASTER_KEY must both be set (min 16 characters).');
  process.exit(1);
}
if (oldKey === newKey) {
  console.error('The new master key must differ from the previous key.');
  process.exit(1);
}

const client = new pg.Client({
  host: process.env.POSTGRES_HOST || 'localhost',
  port: Number(process.env.POSTGRES_PORT || 5432),
  database: process.env.POSTGRES_DB || 'nova',
  user: process.env.POSTGRES_USER || 'nova_app',
  password: process.env.POSTGRES_PASSWORD || 'changeme',
});

await client.connect();
try {
  await client.query('BEGIN');
  const updated = await client.query(
    `UPDATE tenant_credentials
        SET secret_enc = pgp_sym_encrypt(pgp_sym_decrypt(secret_enc, $1)::text, $2::text),
            updated_at = now()
      WHERE secret_enc IS NOT NULL`,
    [oldKey, newKey],
  );

  const sources = await client.query(
    `SELECT 1 FROM information_schema.columns
      WHERE table_name = 'data_sources' AND column_name = 'secret_enc'`,
  );
  let sourceCount = 0;
  if (sources.rowCount) {
    const result = await client.query(
      `UPDATE data_sources
          SET secret_enc = pgp_sym_encrypt(pgp_sym_decrypt(secret_enc, $1)::text, $2::text)
        WHERE secret_enc IS NOT NULL`,
      [oldKey, newKey],
    );
    sourceCount = result.rowCount ?? 0;
  }

  const userUpdate = await client.query(
    `UPDATE users
        SET mfa_secret_enc = CASE
              WHEN mfa_secret_enc IS NULL THEN NULL
              ELSE pgp_sym_encrypt(pgp_sym_decrypt(mfa_secret_enc, $1)::text, $2::text)
            END,
            mfa_pending_secret_enc = CASE
              WHEN mfa_pending_secret_enc IS NULL THEN NULL
              ELSE pgp_sym_encrypt(pgp_sym_decrypt(mfa_pending_secret_enc, $1)::text, $2::text)
            END
      WHERE mfa_secret_enc IS NOT NULL OR mfa_pending_secret_enc IS NOT NULL`,
    [oldKey, newKey],
  );
  const rotatedUserCount = userUpdate.rowCount ?? 0;

  const directoryUpdate = await client.query(
    `UPDATE tenant_provider_settings
        SET config = jsonb_set(
              config,
              '{bindPasswordEnc}',
              to_jsonb(encode(pgp_sym_encrypt(pgp_sym_decrypt(decode(config->>'bindPasswordEnc', 'hex'), $1)::text, $2::text), 'hex'))
            ),
            updated_at = now()
      WHERE kind = 'ldap'
        AND COALESCE(config->>'bindPasswordEnc', '') <> ''`,
    [oldKey, newKey],
  );
  const rotatedDirectoryCount = directoryUpdate.rowCount ?? 0;
  const rotatedCredentialCount = updated.rowCount ?? 0;

  await client.query('COMMIT');
  console.log(
    `Re-encrypted ${rotatedCredentialCount} tenant credential(s), ${sourceCount} data source secret(s), `
    + `${rotatedUserCount} user MFA row(s), and ${rotatedDirectoryCount} directory setting row(s).`,
  );
  console.log('Set CREDENTIALS_MASTER_KEY to the new value on nova-engine and nova-worker, then restart both.');
} catch (err) {
  await client.query('ROLLBACK');
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await client.end();
}
