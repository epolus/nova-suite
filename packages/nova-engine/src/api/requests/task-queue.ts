/* SPDX-License-Identifier: AGPL-3.0-only */
import type { PoolClient } from 'pg';
import { paginationMeta, sqlSortDirection } from '../../domain/list-query';

const TASK_SORT_COLUMNS: Record<string, string> = {
  number: 'rt.number',
  name: 'rt.name',
  task_type: 'rt.task_type',
  status: 'rt.status',
  request_number: 'r.number',
  service_item_name: 'si.name',
  requester_name: 'req_user.display_name',
  assigned_group_name: 'ag.name',
  assigned_to_name: 'u.display_name',
  created_at: 'rt.created_at',
  completed_at: 'rt.completed_at',
  sla: 'rt.sla_due_at',
  sla_due_at: 'rt.sla_due_at',
};

export interface RequestTaskQueueFilters {
  conditions: string[];
  params: unknown[];
  whereClause: string;
}

/** Shared WHERE builder for the cross-request task queue. */
export function buildRequestTaskQueueFilters(
  query: Record<string, unknown>,
  userId: string,
): RequestTaskQueueFilters {
  const conditions: string[] = [];
  const params: unknown[] = [];
  let paramIdx = 0;

  if (typeof query.status === 'string' && query.status) {
    paramIdx++;
    conditions.push(`rt.status = $${paramIdx}`);
    params.push(query.status);
  } else {
    conditions.push(`rt.status IN ('pending', 'in_progress')`);
  }

  if (query.exclude_approvals === 'true') {
    conditions.push(`rt.task_type <> 'approval'`);
  }

  if (query.assigned_to_me === 'true') {
    paramIdx++;
    const assignedParam = paramIdx;
    params.push(userId);
    paramIdx++;
    const managerParam = paramIdx;
    params.push(userId);
    conditions.push(
      `(rt.assigned_to = $${assignedParam}
        OR (
          rt.assigned_to IS NULL
          AND rt.assigned_group_id IN (
            SELECT group_id FROM assignment_group_members WHERE user_id = $${assignedParam}
          )
        )
        OR (
          rt.task_type = 'approval'
          AND rt.assigned_group_id IS NULL
          AND rt.assigned_to IS NULL
          AND EXISTS (
            SELECT 1 FROM users req_u
            WHERE req_u.id = COALESCE(r.requested_for, r.requester_id)
              AND req_u.manager_id = $${managerParam}
          )
        ))`,
    );
  }

  if (query.my_groups === 'true') {
    paramIdx++;
    conditions.push(
      `rt.assigned_group_id IN (SELECT group_id FROM assignment_group_members WHERE user_id = $${paramIdx})`,
    );
    params.push(userId);
  }

  if (typeof query.search === 'string' && query.search) {
    paramIdx++;
    conditions.push(
      `(rt.name ILIKE $${paramIdx} OR r.number ILIKE $${paramIdx} OR si.name ILIKE $${paramIdx})`,
    );
    params.push(`%${query.search}%`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  return { conditions, params, whereClause };
}

export async function countRequestTaskQueue(
  client: PoolClient,
  userId: string,
  query: Record<string, unknown>,
): Promise<number> {
  const { params, whereClause } = buildRequestTaskQueueFilters(query, userId);
  const countResult = await client.query(
    `SELECT count(*) FROM request_tasks rt
     JOIN requests r ON r.id = rt.request_id
     JOIN service_items si ON si.id = r.service_item_id
     ${whereClause}`,
    params,
  );
  return parseInt(String(countResult.rows[0]?.count ?? '0'), 10);
}

export async function listRequestTaskQueue(
  client: PoolClient,
  userId: string,
  query: Record<string, unknown>,
  page: number,
  limit: number,
): Promise<{
  tasks: unknown[];
  pagination: { page: number; limit: number; total: number; pages: number };
}> {
  const { params, whereClause } = buildRequestTaskQueueFilters(query, userId);
  const total = await countRequestTaskQueue(client, userId, query);
  const offset = (page - 1) * limit;
  const listParams = [...params, limit, offset];
  const sortCol = typeof query.sort_by === 'string' && TASK_SORT_COLUMNS[query.sort_by]
    ? TASK_SORT_COLUMNS[query.sort_by]
    : 'rt.created_at';
  const sortDir = sqlSortDirection(query.sort_dir);
  const result = await client.query(
    `SELECT rt.*,
            r.number AS request_number,
            r.status AS request_status,
            r.requester_id AS requester_id,
            r.requested_for AS requested_for,
            r.service_item_id AS service_item_id,
            si.name AS service_item_name,
            req_user.display_name AS requester_name,
            u.display_name AS assigned_to_name,
            cb.display_name AS completed_by_name,
            ag.name AS assigned_group_name
     FROM request_tasks rt
     JOIN requests r ON r.id = rt.request_id
     JOIN service_items si ON si.id = r.service_item_id
     JOIN users req_user ON req_user.id = r.requester_id
     LEFT JOIN users u ON u.id = rt.assigned_to
     LEFT JOIN users cb ON cb.id = rt.completed_by
     LEFT JOIN assignment_groups ag ON ag.id = rt.assigned_group_id
     ${whereClause}
     ORDER BY ${sortCol} ${sortDir}
     LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
    listParams,
  );
  return {
    tasks: result.rows,
    pagination: paginationMeta(page, limit, total),
  };
}
