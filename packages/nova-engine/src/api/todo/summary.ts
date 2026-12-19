/* SPDX-License-Identifier: AGPL-3.0-only */
import type { PoolClient } from 'pg';
import { countPendingApprovals } from '../approvals/pending';
import { listChanges } from '../changes/list';
import { listChangeTaskQueue } from '../changes/tasks';
import { listIncidents } from '../incidents/list';
import { listProblemTaskQueue } from '../problems/task-queue';
import { listRequestTaskQueue } from '../requests/task-queue';

export type TodoScope = 'me' | 'group';

export type TodoSummary = {
  incidents: number;
  request_tasks: number;
  changes: number;
  change_tasks: number;
  approvals: number;
  problems: number;
  problem_tasks: number;
  major_incidents: number;
  improvements: number;
  releases: number;
  total: number;
};

async function countQuery(client: PoolClient, sql: string, params: unknown[] = []): Promise<number> {
  const result = await client.query(sql, params);
  return Number(result.rows[0]?.count ?? result.rows[0]?.total ?? 0);
}

export async function getTodoSummary(
  client: PoolClient,
  args: {
    scope: TodoScope;
    userId: string;
    canReadAllIncidents: boolean;
    hasChangeRole: boolean;
    hasProblemRole: boolean;
    canAccessImprovements: boolean;
    canReadReleases: boolean;
  },
): Promise<TodoSummary> {
  const mine = args.scope === 'me';
  const incidentFilter = mine ? { assigned_to_me: 'true' } : { my_groups: 'true' };
  const taskFilter = mine
    ? { assigned_to_me: 'true', exclude_approvals: 'true' }
    : { my_groups: 'true', exclude_approvals: 'true' };
  const changeFilter = mine ? { assigned_to_me: 'true' } : { my_groups: 'true' };
  const changeTaskFilter = mine ? { assigned_to_me: 'true' } : { my_groups: 'true' };
  const problemTaskFilter = mine ? { assigned_to_me: 'true' } : { my_groups: 'true' };

  const [
    incidents,
    requestTasks,
    changes,
    changeTasks,
    approvals,
    problems,
    problemTasks,
    majorIncidents,
    improvements,
    releases,
  ] = await Promise.all([
    listIncidents(client, incidentFilter, { id: args.userId }, {
      isFulfiller: args.canReadAllIncidents,
      page: 1,
      limit: 1,
    }).then((r) => r.pagination.total),
    listRequestTaskQueue(client, args.userId, taskFilter, 1, 1).then((r) => r.pagination.total),
    args.hasChangeRole
      ? listChanges(client, changeFilter, { id: args.userId }, {
        hasChangeRole: args.hasChangeRole,
        page: 1,
        limit: 1,
      }).then((r) => r.pagination.total)
      : Promise.resolve(0),
    args.hasChangeRole
      ? listChangeTaskQueue(client, args.userId, changeTaskFilter, 1, 1).then((r) => r.pagination.total)
      : Promise.resolve(0),
    countPendingApprovals(client, { groupOnly: !mine }),
    args.hasProblemRole
      ? countQuery(
        client,
        `SELECT count(*)::int AS count FROM problems p
       WHERE p.tenant_id = current_tenant_id()
         AND p.status NOT IN ('resolved', 'closed', 'cancelled')
         AND ${mine
           ? 'p.assigned_to = $1'
           : `p.assignment_group_id IN (SELECT group_id FROM assignment_group_members WHERE user_id = $1)`}`,
        [args.userId],
      )
      : Promise.resolve(0),
    args.hasProblemRole
      ? listProblemTaskQueue(client, args.userId, problemTaskFilter, 1, 1).then((r) => r.pagination.total)
      : Promise.resolve(0),
    countQuery(
      client,
      mine
        ? `SELECT count(*)::int AS count FROM major_incidents mi
           WHERE mi.tenant_id = current_tenant_id()
             AND mi.status::text NOT IN ('resolved', 'cancelled')
             AND EXISTS (
               SELECT 1 FROM major_incident_participants mp
               WHERE mp.major_incident_id = mi.id AND mp.user_id = $1
             )`
        : `SELECT count(*)::int AS count FROM major_incidents mi
           WHERE mi.tenant_id = current_tenant_id()
             AND mi.status::text NOT IN ('resolved', 'cancelled')
             AND mi.assigned_team_id IN (
               SELECT group_id FROM assignment_group_members WHERE user_id = $1
             )`,
      [args.userId],
    ),
    mine && args.canAccessImprovements
      ? countQuery(
        client,
        `SELECT count(*)::int AS count FROM improvements i
         WHERE i.tenant_id = current_tenant_id()
           AND i.owner_user_id = $1
           AND i.status IN ('registered', 'in_progress')`,
        [args.userId],
      )
      : Promise.resolve(0),
    mine && args.canReadReleases
      ? countQuery(
        client,
        `SELECT count(*)::int AS count FROM releases r
         WHERE r.tenant_id = current_tenant_id()
           AND r.owner_user_id = $1
           AND r.status IN ('planned', 'in_progress')`,
        [args.userId],
      )
      : Promise.resolve(0),
  ]);

  const summary = {
    incidents,
    request_tasks: requestTasks,
    changes,
    change_tasks: changeTasks,
    approvals,
    problems,
    problem_tasks: problemTasks,
    major_incidents: majorIncidents,
    improvements,
    releases,
    total: 0,
  };
  summary.total = Object.entries(summary)
    .filter(([key]) => key !== 'total')
    .reduce((sum, [, value]) => sum + Number(value), 0);
  return summary;
}
