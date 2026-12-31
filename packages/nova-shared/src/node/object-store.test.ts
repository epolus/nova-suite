/* SPDX-License-Identifier: AGPL-3.0-only */
import { afterEach, describe, expect, it } from 'vitest';
import { objectStoreBackend, tenantObjectKey } from './object-store';

const KEYS = [
  'S3_BUCKET',
  'AZURE_STORAGE_CONTAINER',
  'AZURE_STORAGE_CONNECTION_STRING',
  'AZURE_STORAGE_ACCOUNT',
] as const;

const original = Object.fromEntries(KEYS.map((key) => [key, process.env[key]]));

afterEach(() => {
  for (const key of KEYS) {
    if (original[key] === undefined) delete process.env[key];
    else process.env[key] = original[key];
  }
});

describe('tenantObjectKey', () => {
  it('prefixes attachment keys with the tenant id', () => {
    expect(tenantObjectKey('tenant-a', 'incident/id/file.txt')).toBe('tenant-a/incident/id/file.txt');
  });

  it('keeps keys that are already tenant-prefixed', () => {
    expect(tenantObjectKey('tenant-a', 'tenant-a/incident/id/file.txt')).toBe('tenant-a/incident/id/file.txt');
  });
});

describe('objectStoreBackend', () => {
  it('defaults to local disk', () => {
    for (const key of KEYS) delete process.env[key];
    expect(objectStoreBackend()).toBe('local');
  });

  it('selects S3 when a bucket is configured', () => {
    for (const key of KEYS) delete process.env[key];
    process.env.S3_BUCKET = 'nova-uploads';
    expect(objectStoreBackend()).toBe('s3');
  });

  it('selects Azure Blob when a container and account are configured', () => {
    for (const key of KEYS) delete process.env[key];
    process.env.AZURE_STORAGE_CONTAINER = 'nova';
    process.env.AZURE_STORAGE_ACCOUNT = 'novastore';
    expect(objectStoreBackend()).toBe('azure');
  });
});
