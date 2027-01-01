/* SPDX-License-Identifier: AGPL-3.0-only */
import { readFileSync } from 'node:fs';
import { envSecret } from './secret-env';

export type TemporalTlsConfig = true | {
  clientCertPair?: { crt: Buffer; key: Buffer };
  serverRootCACertificate?: Buffer;
};

export type TemporalConnectConfig = {
  address: string;
  tls?: TemporalTlsConfig;
  apiKey?: string;
  metadata?: Record<string, string>;
};

function readOptionalFile(pathValue: string | undefined): Buffer | undefined {
  if (!pathValue) return undefined;
  return readFileSync(pathValue);
}

function envFlag(name: string): boolean {
  return process.env[name] === 'true';
}

/** Connection options for self-hosted Temporal or Temporal Cloud (TLS + API key or mTLS). */
export function temporalConnectConfig(address = process.env.TEMPORAL_ADDRESS || 'localhost:7233'): TemporalConnectConfig {
  const apiKey = envSecret('TEMPORAL_API_KEY');
  const certPath = process.env.TEMPORAL_TLS_CERT_PATH;
  const keyPath = process.env.TEMPORAL_TLS_KEY_PATH;
  const caPath = process.env.TEMPORAL_TLS_CA_PATH;
  const tlsEnabled = envFlag('TEMPORAL_TLS') || Boolean(apiKey) || Boolean(certPath && keyPath);

  const config: TemporalConnectConfig = { address };
  if (!tlsEnabled) return config;

  if (certPath && keyPath) {
    config.tls = {
      clientCertPair: {
        crt: readOptionalFile(certPath)!,
        key: readOptionalFile(keyPath)!,
      },
      serverRootCACertificate: readOptionalFile(caPath),
    };
  } else if (caPath) {
    config.tls = { serverRootCACertificate: readOptionalFile(caPath) };
  } else {
    config.tls = true;
  }

  if (apiKey) {
    config.apiKey = apiKey;
    config.metadata = { authorization: `Bearer ${apiKey}` };
  }
  return config;
}
