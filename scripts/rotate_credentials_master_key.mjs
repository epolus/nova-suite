#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// Re-encrypt tenant_credentials from OLD_CREDENTIALS_MASTER_KEY to CREDENTIALS_MASTER_KEY.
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

  await client.query('COMMIT');
  console.log(`Re-encrypted ${updated.rowCount ?? 0} tenant credential(s) and ${sourceCount} data source secret(s).`);
  console.log('Set CREDENTIALS_MASTER_KEY to the new value on nova-engine and nova-worker, then restart both.');
} catch (err) {
  await client.query('ROLLBACK');
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await client.end();
}
