/* SPDX-License-Identifier: AGPL-3.0-only */
import { readFileSync } from 'node:fs';

export type PostgresSslConfig = {
  rejectUnauthorized: boolean;
  ca?: string;
};

/** TLS options for node-postgres against Compose Postgres or managed RDS / Azure. */
export function postgresSslConfig(
  sslMode = process.env.POSTGRES_SSLMODE || 'disable',
  caPath = process.env.POSTGRES_SSL_CA_PATH,
): PostgresSslConfig | undefined {
  if (!sslMode || sslMode === 'disable') return undefined;
  const ssl: PostgresSslConfig = {
    rejectUnauthorized: sslMode === 'verify-full' || sslMode === 'verify-ca',
  };
  if (caPath) ssl.ca = readFileSync(caPath, 'utf8');
  return ssl;
}
