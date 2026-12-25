/* SPDX-License-Identifier: AGPL-3.0-only */
// ─── Nova Suite – Change list / nav / stats / calendar services ───
// Plain-argument services (PoolClient + args). No Request/Response.
import type { PoolClient } from 'pg';
import { appendPrefixColumnFilters, paginationMeta, sqlSortDirection } from '../../domain/list-query';
import { currentSortValueSql, keysetNeighborClauses } from '../../domain/keyset-nav';
import type { ChangeListUser } from './types';
import { resolveCancelledChangeStage } from './workflow';

/** Per-column "starts with" filters (cf.column=value) for list/nav queries. */
export const CHANGE_CF_MAP: Record<string, string> = {
  number: 'c.number',
  title: 'c.title',
  status: 'c.status::text',
  stage: 'c.stage::text',
  risk_level: 'c.risk_level::text',
  priority: 'c.priority::text',
  change_type_name: 'ct.name',
  assignment_group_name: 'ag.name',
  assigned_to_name: 'u.display_name',
  requested_by_name: 'r.display_name',
  scheduled_start: 'c.scheduled_start::text',
  updated_at: 'c.updated_at::text',
};

export const CHANGE_LIST_FROM = `FROM changes c
         JOIN change_types ct ON ct.id = c.change_type_id
         LEFT JOIN assignment_groups ag ON ag.id = c.assignment_group_id
         LEFT JOIN users u ON u.id = c.assigned_to
         LEFT JOIN users r ON r.id = c.requested_by`;

const CHANGE_SORT_COLS: Record<string, string> = {
  number: 'c.number',
  title: 'c.title',
  status: 'c.status',
  stage: 'c.stage',
  risk_level: 'c.risk_level',
  priority: 'c.priority',
  scheduled_start: 'c.scheduled_start',
  sla_due_at: 'c.sla_due_at',
  updated_at: 'c.updated_at',
  created_at: 'c.created_at',
};

export function appendChangeColumnFilters(
  query: Record<string, unknown>,
  conditions: string[],
  params: unknown[],
  idx: number,
): number {
  return appendPrefixColumnFilters(query, CHANGE_CF_MAP, conditions, params, idx);
}

export interface ChangeListFilters {
  conditions: string[];
  params: unknown[];
  paramIdx: number;
  whereClause: string;
  orderClause: string;
}

/**
 * Shared WHERE / ORDER BY builder for the list and prev/next-nav queries.
 * The list endpoint additionally honours `assignment_group_id`; nav does not.
 */
export function buildChangeListFilters(
  query: Record<string, unknown>,
  user: ChangeListUser,
  opts: { hasChangeRole: boolean; includeAssignmentGroup: boolean },
): ChangeListFilters {
  const conditions: string[] = ['c.tenant_id = current_tenant_id()'];
  const params: unknown[] = [];
  let idx = 1;

  if (!opts.hasChangeRole) {
    conditions.push(`(c.requested_by = $${idx} OR c.assigned_to = $${idx})`);
    params.push(user.id);
    idx++;
  }
  if (query.status === 'active' || query.is_active === 'true') {
    conditions.push('c.is_active = true');
  } else if (query.is_active === 'false') {
    conditions.push('c.is_active = false');
  }
  if (query.status && query.status !== 'active') { conditions.push(`c.status = $${idx++}::change_status_enum`); params.push(query.status); }
  else if (query.status_not_in) {
    const excluded = String(query.status_not_in).split(',').map((s) => s.trim()).filter(Boolean);
    if (excluded.length > 0) {
      const placeholders = excluded.map(() => `$${idx++}::change_status_enum`);
      conditions.push(`c.status NOT IN (${placeholders.join(', ')})`);
      params.push(...excluded);
    }
  } else if (query.assigned_to_me === 'true' || query.my_groups === 'true' || query.open === 'true') {
    conditions.push(`c.status NOT IN ('closed'::change_status_enum, 'cancelled'::change_status_enum, 'rejected'::change_status_enum)`);
  }
  if (query.assigned_to_me === 'true') {
    conditions.push(`c.assigned_to = $${idx++}`);
    params.push(user.id);
  }
  if (query.my_groups === 'true') {
    conditions.push(
      `c.assignment_group_id IN (SELECT group_id FROM assignment_group_members WHERE user_id = $${idx++})`,
    );
    params.push(user.id);
  }
  if (query.stage) { conditions.push(`c.stage = $${idx++}::change_stage_enum`); params.push(query.stage); }
  if (query.risk_level) { conditions.push(`c.risk_level = $${idx++}::change_risk_enum`); params.push(query.risk_level); }
  if (query.change_type_id) { conditions.push(`c.change_type_id = $${idx++}`); params.push(query.change_type_id); }
  if (opts.includeAssignmentGroup && query.assignment_group_id) {
    conditions.push(`c.assignment_group_id = $${idx++}`);
    params.push(query.assignment_group_id);
  }
  if (query.search) {
    conditions.push(`(c.number ILIKE $${idx} OR c.title ILIKE $${idx} OR c.description ILIKE $${idx})`);
    params.push(`%${query.search}%`);
    idx++;
  }

  idx = appendChangeColumnFilters(query, conditions, params, idx);

  const whereClause = `WHERE ${conditions.join(' AND ')}`;
  const sortCol = CHANGE_SORT_COLS[String(query.sort_by || '')];
  const sortDir = sqlSortDirection(query.sort_dir);
  const orderSortCol = sortCol || 'c.updated_at';
  const orderSortDir = sortCol ? sortDir : 'DESC';
  const orderClause = `ORDER BY ${orderSortCol} ${orderSortDir} NULLS LAST, c.id ${orderSortDir}`;

  return { conditions, params, paramIdx: idx, whereClause, orderClause };
}

function changeListCountFrom(query: Record<string, unknown>): string {
  const needsJoin = ['change_type_name', 'assignment_group_name', 'assigned_to_name', 'requested_by_name']
    .some((key) => typeof query[`cf.${key}`] === 'string' && query[`cf.${key}`]);
  return needsJoin ? CHANGE_LIST_FROM : 'FROM changes c';
}

export async function countChanges(
  client: PoolClient,
  query: Record<string, unknown>,
  user: ChangeListUser,
  opts: { hasChangeRole: boolean },
): Promise<number> {
  const { params, whereClause } = buildChangeListFilters(query, user, {
    hasChangeRole: opts.hasChangeRole,
    includeAssignmentGroup: true,
  });
  const count = await client.query(
    `SELECT count(*)
         ${changeListCountFrom(query)}
         ${whereClause}`,
    params,
  );
  return Number(count.rows[0]?.count || 0);
}

// ─── GET /api/changes ───

export async function listChanges(
  client: PoolClient,
  query: Record<string, unknown>,
  user: ChangeListUser,
  opts: { hasChangeRole: boolean; page: number; limit: number },
): Promise<{
  changes: unknown[];
  pagination: { page: number; limit: number; total: number; pages: number };
}> {
  const { page, limit } = opts;
  const offset = (page - 1) * limit;
  const { params, paramIdx, whereClause, orderClause } = buildChangeListFilters(query, user, {
    hasChangeRole: opts.hasChangeRole,
    includeAssignmentGroup: true,
  });
  const idx = paramIdx;

  const total = await countChanges(client, query, user, { hasChangeRole: opts.hasChangeRole });
  params.push(limit, offset);
  const list = await client.query(
    `SELECT c.*,
                ct.name AS change_type_name,
                ag.name AS assignment_group_name,
                u.display_name AS assigned_to_name,
                r.display_name AS requested_by_name,
                COALESCE(conflicts.conflict_count, 0)::int AS conflict_count,
                COALESCE(approvals.pending_approvals, 0)::int AS pending_approvals
         FROM changes c
         JOIN change_types ct ON ct.id = c.change_type_id
         LEFT JOIN assignment_groups ag ON ag.id = c.assignment_group_id
         LEFT JOIN users u ON u.id = c.assigned_to
         LEFT JOIN users r ON r.id = c.requested_by
         LEFT JOIN (
           SELECT change_id, count(*) AS conflict_count
           FROM change_conflicts
           WHERE tenant_id = current_tenant_id()
           GROUP BY change_id
         ) conflicts ON conflicts.change_id = c.id
         LEFT JOIN (
           SELECT change_id, count(*) FILTER (WHERE status = 'pending') AS pending_approvals
           FROM change_approvals
           WHERE tenant_id = current_tenant_id()
           GROUP BY change_id
         ) approvals ON approvals.change_id = c.id
         ${whereClause}
         ${orderClause}
         LIMIT $${idx} OFFSET $${idx + 1}`,
    params,
  );
  const changes = await Promise.all(list.rows.map(async (row: Record<string, unknown>) => ({
    ...row,
    stage: await resolveCancelledChangeStage(client, row),
  })));
  return {
    changes,
    pagination: paginationMeta(page, limit, total),
  };
}

// ─── GET /api/changes/stats ───

export async function getChangeStats(
  client: PoolClient,
): Promise<{ open_total: number; pending_approval: number }> {
  const r = await client.query(
    `SELECT
         COUNT(*) FILTER (WHERE status NOT IN ('closed','cancelled','rejected'))::int AS open_total,
         COUNT(*) FILTER (WHERE status = 'pending_approval')::int AS pending_approval
       FROM changes`,
  );
  const row = r.rows[0];
  return { open_total: row.open_total, pending_approval: row.pending_approval };
}

// ─── GET /api/changes/nav ───

export async function getChangeNav(
  client: PoolClient,
  query: Record<string, unknown>,
  user: ChangeListUser,
  opts: { hasChangeRole: boolean },
): Promise<{ prev_id: string | null; next_id: string | null }> {
  const currentId = String(query.current || '');
  if (!currentId) return { prev_id: null, next_id: null };

  const { params, whereClause } = buildChangeListFilters(query, user, {
    hasChangeRole: opts.hasChangeRole,
    includeAssignmentGroup: false,
  });
  const sortCol = CHANGE_SORT_COLS[String(query.sort_by || '')];
  const sortExpr = sortCol || 'c.updated_at';
  const sortDir = (sortCol ? sqlSortDirection(query.sort_dir) : 'DESC') as 'ASC' | 'DESC';
  const current = await client.query(
    `SELECT (${sortExpr} IS NULL) AS sort_is_null, c.id
       ${CHANGE_LIST_FROM}
       ${whereClause} AND c.id = $${params.length + 1}`,
    [...params, currentId],
  );
  if (current.rows.length === 0) return { prev_id: null, next_id: null };

  const idParam = `$${params.length + 1}`;
  const clauses = keysetNeighborClauses(
    sortExpr,
    'c.id',
    sortDir,
    currentSortValueSql(sortExpr, CHANGE_LIST_FROM, 'c.id', idParam),
    idParam,
    Boolean(current.rows[0].sort_is_null),
  );
  const neighborParams = [...params, currentId];
  const [prev, next] = await Promise.all([
    client.query(
      `SELECT c.id ${CHANGE_LIST_FROM} ${whereClause} AND ${clauses.prevWhere} ${clauses.prevOrder} LIMIT 1`,
      neighborParams,
    ),
    client.query(
      `SELECT c.id ${CHANGE_LIST_FROM} ${whereClause} AND ${clauses.nextWhere} ${clauses.nextOrder} LIMIT 1`,
      neighborParams,
    ),
  ]);
  return {
    prev_id: prev.rows[0]?.id ?? null,
    next_id: next.rows[0]?.id ?? null,
  };
}

// ─── GET /api/changes/calendar ───

export async function getChangeCalendar(
  client: PoolClient,
  range: { from: string | null; to: string | null },
): Promise<{ changes: unknown[]; blackouts: unknown[] }> {
  const { from, to } = range;
  const params: unknown[] = [];
  let where = `c.tenant_id = current_tenant_id()`;
  if (from) {
    params.push(from);
    where += ` AND c.scheduled_end >= $${params.length}::timestamptz`;
  }
  if (to) {
    params.push(to);
    where += ` AND c.scheduled_start <= $${params.length}::timestamptz`;
  }
  const rows = await client.query(
    `SELECT c.id, c.number, c.title, c.status, c.risk_level, c.category, c.scheduled_start, c.scheduled_end,
              ct.name AS change_type_name, ag.name AS assignment_group_name,
              COALESCE(conflicts.conflict_count, 0)::int AS conflict_count
       FROM changes c
       JOIN change_types ct ON ct.id = c.change_type_id
       LEFT JOIN assignment_groups ag ON ag.id = c.assignment_group_id
       LEFT JOIN (
         SELECT change_id, count(*) AS conflict_count
         FROM change_conflicts
         WHERE tenant_id = current_tenant_id()
         GROUP BY change_id
       ) conflicts ON conflicts.change_id = c.id
       WHERE ${where}
       ORDER BY c.scheduled_start NULLS LAST, c.updated_at DESC`,
    params,
  );
  const blackouts = await client.query(
    `SELECT *
       FROM change_blackouts
       WHERE tenant_id = current_tenant_id()
       ORDER BY start_date`,
  );
  return { changes: rows.rows, blackouts: blackouts.rows };
}
