/* SPDX-License-Identifier: AGPL-3.0-only */
import type { PoolClient } from 'pg';

export type UserLookupQuery = {
  q?: string;
  ids?: string[];
  limit?: number;
};

export function parseUserLookupQuery(query: Record<string, unknown>): UserLookupQuery {
  const q = typeof query.q === 'string' ? query.q.trim() : '';
  const ids = typeof query.ids === 'string'
    ? query.ids.split(',').map((id) => id.trim()).filter(Boolean).slice(0, 50)
    : [];
  const rawLimit = Number(query.limit ?? (ids.length > 0 ? ids.length : 20));
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.trunc(rawLimit), 1), 50) : 20;
  return { q, ids, limit };
}

export async function lookupActiveUsers(
  client: PoolClient,
  opts: UserLookupQuery & { tenantId?: string },
): Promise<unknown[]> {
  const conditions = ['u.is_active = true'];
  const params: unknown[] = [];
  if (opts.tenantId) {
    params.push(opts.tenantId);
    conditions.push(`u.tenant_id = $${params.length}`);
  }
  if (opts.ids && opts.ids.length > 0) {
    params.push(opts.ids);
    conditions.push(`u.id = ANY($${params.length}::uuid[])`);
  } else if (opts.q) {
    params.push(`%${opts.q}%`);
    conditions.push(`(
      u.display_name ILIKE $${params.length}
      OR u.email ILIKE $${params.length}
      OR COALESCE(u.user_id, '') ILIKE $${params.length}
    )`);
  }
  const limit = opts.ids && opts.ids.length > 0 ? opts.ids.length : (opts.limit ?? 20);
  params.push(limit);
  const result = await client.query(
    `SELECT u.id, u.email, u.display_name, u.user_id, u.phone, u.mobile, u.vip,
            COALESCE(
              array_agg(r.name ORDER BY r.name) FILTER (WHERE r.name IS NOT NULL),
              ARRAY[]::text[]
            ) AS roles
       FROM users u
       LEFT JOIN user_roles ur ON ur.user_id = u.id
       LEFT JOIN roles r ON r.id = ur.role_id
      WHERE ${conditions.join(' AND ')}
      GROUP BY u.id
      ORDER BY u.display_name
      LIMIT $${params.length}`,
    params,
  );
  return result.rows;
}
