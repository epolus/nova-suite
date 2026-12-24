/* SPDX-License-Identifier: AGPL-3.0-only */
import type { PoolClient } from 'pg';
import { paginationMeta, sqlSortDirection } from '../../domain/list-query';

const SORT_COLS: Record<string, string> = {
  title: 't.title',
  status: 't.status',
  task_type: 't.task_type',
  problem_number: 'p.number',
  problem_title: 'p.title',
  assignment_group_name: 'ag.name',
  assigned_to_name: 'u.display_name',
  due_date: 't.due_date',
  updated_at: 't.updated_at',
  created_at: 't.created_at',
};

export function buildProblemTaskQueueFilters(
  query: Record<string, unknown>,
  userId: string,
): { conditions: string[]; params: unknown[]; whereClause: string } {
  const conditions: string[] = ['t.tenant_id = current_tenant_id()'];
  const params: unknown[] = [];
  let idx = 1;

  if (typeof query.status === 'string' && query.status && query.status !== 'all') {
    conditions.push(`t.status = $${idx++}`);
    params.push(query.status);
  } else if (query.status !== 'all') {
    conditions.push(`t.status IN ('pending', 'in_progress', 'blocked')`);
  }

  if (query.assigned_to_me === 'true') {
    conditions.push(`(
      t.assigned_to = $${idx}
      OR (
        t.assigned_to IS NULL
        AND COALESCE(t.assignment_group_id, p.assignment_group_id) IN (
          SELECT group_id FROM assignment_group_members WHERE user_id = $${idx}
        )
      )
    )`);
    params.push(userId);
    idx += 1;
  }

  if (query.my_groups === 'true') {
    conditions.push(`COALESCE(t.assignment_group_id, p.assignment_group_id) IN (
      SELECT group_id FROM assignment_group_members WHERE user_id = $${idx}
    )`);
    params.push(userId);
    idx += 1;
  }

  if (typeof query.search === 'string' && query.search.trim()) {
    conditions.push(`(
      t.title ILIKE $${idx}
      OR p.number ILIKE $${idx}
      OR p.title ILIKE $${idx}
    )`);
    params.push(`%${query.search.trim()}%`);
  }

  return { conditions, params, whereClause: `WHERE ${conditions.join(' AND ')}` };
}

const PROBLEM_TASK_QUEUE_FROM = `FROM problem_tasks t
    JOIN problems p ON p.id = t.problem_id
    LEFT JOIN users u ON u.id = t.assigned_to
    LEFT JOIN assignment_groups ag ON ag.id = COALESCE(t.assignment_group_id, p.assignment_group_id)`;

export async function countProblemTaskQueue(
  client: PoolClient,
  userId: string,
  query: Record<string, unknown>,
): Promise<number> {
  const { params, whereClause } = buildProblemTaskQueueFilters(query, userId);
  const count = await client.query(
    `SELECT count(*)::int AS total FROM problem_tasks t
     JOIN problems p ON p.id = t.problem_id
     ${whereClause}`,
    params,
  );
  return Number(count.rows[0]?.total || 0);
}

export async function listProblemTaskQueue(
  client: PoolClient,
  userId: string,
  query: Record<string, unknown>,
  page: number,
  limit: number,
) {
  const { params, whereClause } = buildProblemTaskQueueFilters(query, userId);
  const from = PROBLEM_TASK_QUEUE_FROM;
  const total = await countProblemTaskQueue(client, userId, query);
  const sortCol = typeof query.sort_by === 'string' && SORT_COLS[query.sort_by]
    ? SORT_COLS[query.sort_by]
    : 't.due_date';
  const sortDir = typeof query.sort_by === 'string' ? sqlSortDirection(query.sort_dir) : 'ASC';
  const offset = (page - 1) * limit;
  const listParams = [...params, limit, offset];
  const rows = await client.query(
    `SELECT t.*,
            p.number AS problem_number,
            p.title AS problem_title,
            u.display_name AS assigned_to_name,
            ag.name AS assignment_group_name
     ${from}
     ${whereClause}
     ORDER BY ${sortCol} ${sortDir} NULLS LAST, t.updated_at DESC
     LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
    listParams,
  );
  return { tasks: rows.rows, pagination: paginationMeta(page, limit, total) };
}
