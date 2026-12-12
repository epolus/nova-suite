/* SPDX-License-Identifier: AGPL-3.0-only */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config';
import { resolveUploadPath } from './upload-path';

function s3Enabled(): boolean {
  return Boolean(process.env.S3_BUCKET && process.env.S3_ENDPOINT && process.env.S3_ACCESS_KEY && process.env.S3_SECRET_KEY);
}

function sha256Hex(value: Buffer | string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function hmac(key: Buffer | string, value: string): Buffer {
  return crypto.createHmac('sha256', key).update(value).digest();
}

function signingKey(secret: string, date: string, region: string): Buffer {
  const kDate = hmac(`AWS4${secret}`, date);
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, 's3');
  return hmac(kService, 'aws4_request');
}

async function s3Request(method: string, key: string, body?: Buffer): Promise<Response> {
  const endpoint = (process.env.S3_ENDPOINT || '').replace(/\/+$/, '');
  const bucket = process.env.S3_BUCKET || '';
  const region = process.env.S3_REGION || 'us-east-1';
  const accessKey = process.env.S3_ACCESS_KEY || '';
  const secretKey = process.env.S3_SECRET_KEY || '';
  const url = new URL(`${endpoint}/${bucket}/${key.split('/').map(encodeURIComponent).join('/')}`);
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(body ?? '');
  const canonicalHeaders = `host:${url.host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
  const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';
  const canonicalRequest = [
    method,
    url.pathname,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');
  const scope = `${dateStamp}/${region}/s3/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256Hex(canonicalRequest)].join('\n');
  const signature = crypto.createHmac('sha256', signingKey(secretKey, dateStamp, region)).update(stringToSign).digest('hex');
  const headers: Record<string, string> = {
    Authorization: `AWS4-HMAC-SHA256 Credential=${accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  return fetch(url, { method, headers, body });
}

function localPath(storageKey: string): string {
  return resolveUploadPath(config.uploads.dir, storageKey);
}

export function tenantObjectKey(tenantId: string, storageKey: string): string {
  if (storageKey.startsWith(`${tenantId}/`)) return storageKey;
  return `${tenantId}/${storageKey}`;
}

export async function putStoredObject(storageKey: string, body: Buffer): Promise<void> {
  if (s3Enabled()) {
    const response = await s3Request('PUT', storageKey, body);
    if (!response.ok) throw new Error(`Object storage write failed (${response.status})`);
    return;
  }
  const fullPath = localPath(storageKey);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, body);
}

export async function getStoredObject(storageKey: string): Promise<Buffer | null> {
  if (s3Enabled()) {
    const response = await s3Request('GET', storageKey);
    if (response.status === 404) return readLocalIfPresent(storageKey);
    if (!response.ok) throw new Error(`Object storage read failed (${response.status})`);
    return Buffer.from(await response.arrayBuffer());
  }
  return readLocalIfPresent(storageKey);
}

function readLocalIfPresent(storageKey: string): Buffer | null {
  try {
    const fullPath = localPath(storageKey);
    if (!fs.existsSync(fullPath)) return null;
    return fs.readFileSync(fullPath);
  } catch {
    return null;
  }
}

export async function deleteStoredObject(storageKey: string): Promise<void> {
  if (s3Enabled()) {
    await s3Request('DELETE', storageKey);
  }
  try {
    const fullPath = localPath(storageKey);
    if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
  } catch {
    /* stored key may be invalid or already gone */
  }
}
