/* SPDX-License-Identifier: AGPL-3.0-only */
import { BlobServiceClient, StorageSharedKeyCredential } from '@azure/storage-blob';
import { DefaultAzureCredential } from '@azure/identity';
import { S3Client, GetObjectCommand, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { envSecret } from './secret-env';

export type ObjectStoreBackend = 'local' | 's3' | 'azure';

function uploadDir(): string {
  return process.env.UPLOAD_DIR || '/data/uploads';
}

function s3Bucket(): string {
  return process.env.S3_BUCKET || '';
}

function azureContainer(): string {
  return process.env.AZURE_STORAGE_CONTAINER || '';
}

export function objectStoreBackend(): ObjectStoreBackend {
  if (azureContainer() && (envSecret('AZURE_STORAGE_CONNECTION_STRING') || process.env.AZURE_STORAGE_ACCOUNT)) {
    return 'azure';
  }
  if (s3Bucket()) return 's3';
  return 'local';
}

export function tenantObjectKey(tenantId: string, storageKey: string): string {
  if (storageKey.startsWith(`${tenantId}/`)) return storageKey;
  return `${tenantId}/${storageKey}`;
}

function resolveLocalPath(storageKey: string): string {
  if (!storageKey || storageKey.includes('\0') || storageKey.includes('..') || path.isAbsolute(storageKey)) {
    throw new Error('Invalid storage key');
  }
  const root = path.resolve(uploadDir());
  const resolved = path.resolve(root, storageKey);
  const prefix = root.endsWith(path.sep) ? root : `${root}${path.sep}`;
  if (!resolved.startsWith(prefix) && resolved !== root) {
    throw new Error('Invalid storage key');
  }
  return resolved;
}

function readLocalIfPresent(storageKey: string): Buffer | null {
  try {
    const fullPath = resolveLocalPath(storageKey);
    if (!fs.existsSync(fullPath)) return null;
    return fs.readFileSync(fullPath);
  } catch {
    return null;
  }
}

function writeLocal(storageKey: string, body: Buffer): void {
  const fullPath = resolveLocalPath(storageKey);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, body);
}

function deleteLocal(storageKey: string): void {
  try {
    const fullPath = resolveLocalPath(storageKey);
    if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
  } catch {
    /* stored key may be invalid or already gone */
  }
}

function s3Client(): S3Client {
  const region = process.env.S3_REGION || process.env.AWS_REGION || 'us-east-1';
  const endpoint = (process.env.S3_ENDPOINT || '').replace(/\/+$/, '') || undefined;
  const accessKey = envSecret('S3_ACCESS_KEY') || process.env.AWS_ACCESS_KEY_ID || '';
  const secretKey = envSecret('S3_SECRET_KEY') || process.env.AWS_SECRET_ACCESS_KEY || '';
  const sessionToken = process.env.S3_SESSION_TOKEN || process.env.AWS_SESSION_TOKEN || undefined;
  return new S3Client({
    region,
    endpoint,
    forcePathStyle: Boolean(endpoint) || process.env.S3_FORCE_PATH_STYLE === 'true',
    credentials: accessKey && secretKey
      ? { accessKeyId: accessKey, secretAccessKey: secretKey, sessionToken }
      : undefined,
  });
}

async function streamToBuffer(body: unknown): Promise<Buffer> {
  if (!body) return Buffer.alloc(0);
  if (Buffer.isBuffer(body)) return body;
  if (body instanceof Uint8Array) return Buffer.from(body);
  const chunks: Buffer[] = [];
  for await (const chunk of body as AsyncIterable<Uint8Array>) {
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

function azureClient(): BlobServiceClient {
  const connection = envSecret('AZURE_STORAGE_CONNECTION_STRING');
  if (connection) return BlobServiceClient.fromConnectionString(connection);
  const account = process.env.AZURE_STORAGE_ACCOUNT || '';
  const key = envSecret('AZURE_STORAGE_KEY');
  const endpoint = process.env.AZURE_STORAGE_ENDPOINT || `https://${account}.blob.core.windows.net`;
  if (key) {
    return new BlobServiceClient(endpoint, new StorageSharedKeyCredential(account, key));
  }
  return new BlobServiceClient(endpoint, new DefaultAzureCredential());
}

async function s3Put(key: string, body: Buffer): Promise<void> {
  await s3Client().send(new PutObjectCommand({ Bucket: s3Bucket(), Key: key, Body: body }));
}

async function s3Get(key: string): Promise<Buffer | null> {
  try {
    const response = await s3Client().send(new GetObjectCommand({ Bucket: s3Bucket(), Key: key }));
    return streamToBuffer(response.Body);
  } catch (err) {
    const status = (err as { $metadata?: { httpStatusCode?: number }; name?: string }).$metadata?.httpStatusCode;
    const name = (err as { name?: string }).name;
    if (status === 404 || name === 'NoSuchKey' || name === 'NotFound') return null;
    throw err;
  }
}

async function s3Delete(key: string): Promise<void> {
  await s3Client().send(new DeleteObjectCommand({ Bucket: s3Bucket(), Key: key }));
}

async function azurePut(key: string, body: Buffer): Promise<void> {
  const container = azureClient().getContainerClient(azureContainer());
  await container.createIfNotExists();
  await container.getBlockBlobClient(key).uploadData(body);
}

async function azureGet(key: string): Promise<Buffer | null> {
  try {
    return await azureClient().getContainerClient(azureContainer()).getBlockBlobClient(key).downloadToBuffer();
  } catch (err) {
    const status = (err as { statusCode?: number }).statusCode;
    if (status === 404) return null;
    throw err;
  }
}

async function azureDelete(key: string): Promise<void> {
  await azureClient().getContainerClient(azureContainer()).getBlockBlobClient(key).deleteIfExists();
}

export async function putStoredObject(storageKey: string, body: Buffer): Promise<void> {
  const backend = objectStoreBackend();
  if (backend === 's3') {
    await s3Put(storageKey, body);
    return;
  }
  if (backend === 'azure') {
    await azurePut(storageKey, body);
    return;
  }
  writeLocal(storageKey, body);
}

export async function getStoredObject(storageKey: string): Promise<Buffer | null> {
  const backend = objectStoreBackend();
  if (backend === 's3') {
    const stored = await s3Get(storageKey);
    return stored ?? readLocalIfPresent(storageKey);
  }
  if (backend === 'azure') {
    const stored = await azureGet(storageKey);
    return stored ?? readLocalIfPresent(storageKey);
  }
  return readLocalIfPresent(storageKey);
}

export async function deleteStoredObject(storageKey: string): Promise<void> {
  const backend = objectStoreBackend();
  if (backend === 's3') await s3Delete(storageKey);
  if (backend === 'azure') await azureDelete(storageKey);
  deleteLocal(storageKey);
}

export function sha256Hex(value: Buffer | string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}
