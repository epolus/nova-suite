/* SPDX-License-Identifier: AGPL-3.0-only */
import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { authenticate, setTenantRLS, releaseTenantClient, getRequestClient } from '../../middleware/auth';
import { config } from '../../config';
import { logger } from '../../logger';
import {
  assertPathSegment,
  assertUuidParam,
  resolveUploadPath,
  safeAttachmentExtension,
  UnsafeUploadPathError,
} from '../../data/upload-path';
import { assertAttachmentAccess, canDeleteAttachment } from './access';

const router = Router();
router.use(authenticate);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.uploads.maxFileSize },
});

const BLOCKED_ATTACHMENT_EXTENSIONS = new Set([
  '.html', '.htm', '.xhtml', '.shtml', '.svg', '.svgz',
  '.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx',
  '.xml', '.xsl', '.xslt', '.swf', '.mhtml', '.mht',
]);

const SAFE_INLINE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'application/pdf',
]);

const ALLOWED_ATTACHMENT_MIME_TYPES = new Set([
  ...SAFE_INLINE_MIME_TYPES,
  'text/plain',
  'text/csv',
  'application/json',
  'application/zip',
  'application/gzip',
  'application/x-gzip',
  'application/msword',
  'application/vnd.ms-excel',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/octet-stream',
]);

function normalizeAttachmentMime(rawMime: string): string {
  const base = String(rawMime || '').split(';')[0].trim().toLowerCase();
  return ALLOWED_ATTACHMENT_MIME_TYPES.has(base) ? base : 'application/octet-stream';
}

function contentDisposition(fileName: string, mimeType: string): string {
  const asciiFallback = fileName.replace(/[^\x20-\x7e]|["\\]/g, '_');
  const disposition = SAFE_INLINE_MIME_TYPES.has(mimeType) ? 'inline' : 'attachment';
  return `${disposition}; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

function ensureDir(dir: string) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

// ─── POST /api/attachments/upload ───
router.post('/upload', upload.single('file'), setTenantRLS, releaseTenantClient,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const client = getRequestClient(req);
      const file = req.file;
      const entityType = req.body.entity_type as string;
      const entityId = req.body.entity_id as string;

      if (!file) { res.status(400).json({ error: 'No file uploaded' }); return; }
      if (!entityType || !entityId) { res.status(400).json({ error: 'entity_type and entity_id are required' }); return; }

      const safeType = assertPathSegment(entityType, 'entity_type');
      const safeId = assertUuidParam(entityId);
      await assertAttachmentAccess(client, req, safeType, safeId, 'write');
      const ext = safeAttachmentExtension(file.originalname);
      if (BLOCKED_ATTACHMENT_EXTENSIONS.has(ext)) {
        res.status(400).json({ error: `File type "${ext}" is not allowed for security reasons` });
        return;
      }
      const rawMime = String(file.mimetype || '').split(';')[0].trim().toLowerCase();
      if (
        rawMime === 'text/html'
        || rawMime === 'application/xhtml+xml'
        || rawMime === 'image/svg+xml'
        || rawMime === 'application/javascript'
        || rawMime === 'text/javascript'
        || rawMime === 'text/xml'
        || rawMime === 'application/xml'
      ) {
        res.status(400).json({ error: `MIME type "${rawMime}" is not allowed for security reasons` });
        return;
      }
      const safeMime = normalizeAttachmentMime(rawMime);
      const storageKey = `${safeType}/${safeId}/${crypto.randomUUID()}${ext}`;
      const fullPath = resolveUploadPath(config.uploads.dir, storageKey);

      ensureDir(path.dirname(fullPath));
      fs.writeFileSync(fullPath, file.buffer);

      const result = await client.query(
        `INSERT INTO attachments (tenant_id, entity_type, entity_id, file_name, mime_type, size_bytes, storage_key, uploaded_by)
         VALUES (current_tenant_id(), $1, $2, $3, $4, $5, $6, $7) RETURNING *`,
        [safeType, safeId, file.originalname, safeMime, file.size, storageKey, req.user!.id],
      );

      const att = result.rows[0];
      res.status(201).json({
        id: att.id,
        file_name: att.file_name,
        mime_type: att.mime_type,
        size_bytes: att.size_bytes,
        uploaded_by: req.user!.display_name,
        created_at: att.created_at,
      });
    } catch (err) {
      next(err);
    }
  },
);

// ─── GET /api/attachments?entity_type=&entity_id= ───
router.get('/', setTenantRLS, releaseTenantClient,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const client = getRequestClient(req);
      const entityType = req.query.entity_type as string;
      const entityId = req.query.entity_id as string;

      if (!entityType || !entityId) { res.status(400).json({ error: 'entity_type and entity_id are required' }); return; }
      await assertAttachmentAccess(client, req, entityType, assertUuidParam(entityId), 'read');

      const queryStart = Date.now();
      const result = await client.query(
        `SELECT a.*, u.display_name AS uploaded_by_name
         FROM attachments a
         LEFT JOIN users u ON u.id = a.uploaded_by
         WHERE a.entity_type = $1 AND a.entity_id = $2
         ORDER BY a.created_at DESC`,
        [entityType, entityId],
      );
      const queryMs = Date.now() - queryStart;
      const requestStartedAt = (req as { _requestStartedAt?: number })._requestStartedAt;
      const dbClientAcquiredAt = (req as { _dbClientAcquiredAt?: number })._dbClientAcquiredAt;
      const authAndPoolMs =
        requestStartedAt != null && dbClientAcquiredAt != null
          ? dbClientAcquiredAt - requestStartedAt
          : null;
      const totalMs = requestStartedAt != null ? Date.now() - requestStartedAt : null;

      logger.info(
        {
          entityType,
          entityId,
          authAndPoolMs,
          queryMs,
          totalMs,
          rowCount: result.rowCount,
        },
        'attachments list timing',
      );
      res.setHeader(
        'Server-Timing',
        `auth-pool;dur=${authAndPoolMs ?? 0}, db;dur=${queryMs}`,
      );

      res.json({ attachments: result.rows });
    } catch (err) {
      next(err);
    }
  },
);

// ─── GET /api/attachments/:id/download ───
router.get('/:id/download', setTenantRLS, releaseTenantClient,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const client = getRequestClient(req);
      const result = await client.query('SELECT * FROM attachments WHERE id = $1', [req.params.id]);

      if (result.rows.length === 0) { res.status(404).json({ error: 'Attachment not found' }); return; }

      const att = result.rows[0];
      await assertAttachmentAccess(client, req, att.entity_type as string, att.entity_id as string, 'read');
      let fullPath: string;
      try {
        fullPath = resolveUploadPath(config.uploads.dir, att.storage_key as string);
      } catch (err) {
        if (err instanceof UnsafeUploadPathError) {
          res.status(404).json({ error: 'File not found on disk' }); return;
        }
        throw err;
      }

      if (!fs.existsSync(fullPath)) { res.status(404).json({ error: 'File not found on disk' }); return; }

      const safeMime = normalizeAttachmentMime(att.mime_type as string);
      res.setHeader('Content-Type', safeMime);
      res.setHeader('Content-Disposition', contentDisposition(att.file_name as string, safeMime));
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Length', String(att.size_bytes));
      fs.createReadStream(fullPath).pipe(res);
    } catch (err) {
      next(err);
    }
  },
);

// ─── DELETE /api/attachments/:id ───
router.delete('/:id', setTenantRLS, releaseTenantClient,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const client = getRequestClient(req);
      const result = await client.query('SELECT * FROM attachments WHERE id = $1', [req.params.id]);

      if (result.rows.length === 0) { res.status(404).json({ error: 'Attachment not found' }); return; }

      const att = result.rows[0];
      await assertAttachmentAccess(client, req, att.entity_type as string, att.entity_id as string, 'write');
      if (!canDeleteAttachment(req, att.entity_type as string, att.uploaded_by as string)) {
        res.status(403).json({ error: 'Only the uploader or staff can delete this attachment' }); return;
      }
      let fullPath: string | null = null;
      try {
        fullPath = resolveUploadPath(config.uploads.dir, att.storage_key as string);
      } catch {
        /* stored key is invalid; still delete the row */
      }

      await client.query('DELETE FROM attachments WHERE id = $1', [req.params.id]);

      if (fullPath) {
        try { fs.unlinkSync(fullPath); } catch { /* file may already be gone */ }
      }

      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
