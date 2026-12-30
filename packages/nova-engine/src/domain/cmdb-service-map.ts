/* SPDX-License-Identifier: AGPL-3.0-only */
import type { PoolClient } from 'pg';
import { AppError } from '../middleware/errorHandler';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const OPEN_INCIDENT_STATUSES_SQL = `('resolved', 'closed', 'cancelled')`;
export const OPEN_CHANGE_STATUSES_SQL = `('closed', 'cancelled', 'rejected')`;

export function parseUuidList(raw: unknown, max = 80): string[] {
  const text = Array.isArray(raw) ? raw.join(',') : String(raw ?? '');
  const ids = [...new Set(text.split(',').map((part) => part.trim()).filter(Boolean))];
  if (ids.length === 0) throw new AppError(400, 'ci_ids is required');
  if (ids.length > max) throw new AppError(400, `ci_ids cannot exceed ${max} items`);
  for (const id of ids) {
    if (!UUID_RE.test(id)) throw new AppError(400, 'Invalid identifier');
  }
  return ids;
}

export function optionalUuid(value: unknown): string | null {
  if (value == null || value === '') return null;
  const text = String(value).trim();
  if (!text) return null;
  if (!UUID_RE.test(text)) throw new AppError(400, 'Invalid identifier');
  return text;
}

export async function assertBusinessServiceCi(
  client: PoolClient,
  tenantId: string,
  ciId: string,
): Promise<void> {
  const result = await client.query(
    `WITH RECURSIVE class_tree AS (
       SELECT id
         FROM ci_classes
        WHERE tenant_id = $1 AND name = 'business_service'
       UNION ALL
       SELECT c.id
         FROM ci_classes c
         JOIN class_tree t ON c.parent_class = t.id
        WHERE c.tenant_id = $1
     )
     SELECT ci.id
       FROM configuration_items ci
       JOIN class_tree ct ON ct.id = ci.class_id
      WHERE ci.id = $2 AND ci.tenant_id = $1`,
    [tenantId, ciId],
  );
  if (result.rows.length === 0) {
    throw new AppError(400, 'cmdb_ci_id must reference a Business Service configuration item');
  }
}

export async function createBusinessServiceCi(
  client: PoolClient,
  tenantId: string,
  name: string,
  displayName: string,
): Promise<string> {
  const cls = await client.query<{ id: string }>(
    `SELECT id FROM ci_classes WHERE tenant_id = $1 AND name = 'business_service' AND is_active = true`,
    [tenantId],
  );
  if (!cls.rows[0]) throw new AppError(400, 'Business Service CI class is not configured');
  const slug = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'service';
  const created = await client.query<{ id: string }>(
    `INSERT INTO configuration_items (tenant_id, class_id, name, display_name, status, environment, attributes)
     VALUES ($1, $2, $3, $4, 'installed', 'production', '{}'::jsonb)
     RETURNING id`,
    [tenantId, cls.rows[0].id, slug, displayName],
  );
  return created.rows[0]!.id;
}
