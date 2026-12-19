/* SPDX-License-Identifier: AGPL-3.0-only */
import type { PoolClient } from 'pg';

export async function countPendingApprovals(
  client: PoolClient,
  opts: { groupOnly?: boolean } = {},
): Promise<number> {
  const groupOnly = opts.groupOnly === true;
  const result = await client.query(
    `
      SELECT (
        ${groupOnly ? '0' : `(SELECT COUNT(*) FROM change_approvals
         WHERE tenant_id = current_tenant_id()
           AND approver_user_id = current_user_id()
           AND status = 'pending')`}
        +
        (SELECT COUNT(*) FROM change_approvals ca
         JOIN assignment_group_members agm
           ON agm.group_id = ca.approver_group_id
          AND agm.tenant_id = current_tenant_id()
          AND agm.user_id = current_user_id()
         WHERE ca.tenant_id = current_tenant_id()
           AND ca.status = 'pending'
           AND ca.approver_user_id IS NULL)
        +
        (SELECT COUNT(*) FROM kb_article_approvals kaa
         JOIN assignment_group_members agm
           ON agm.group_id = kaa.assignment_group_id
          AND agm.tenant_id = current_tenant_id()
          AND agm.user_id = current_user_id()
         WHERE kaa.tenant_id = current_tenant_id()
           AND kaa.status = 'pending'
           AND kaa.step_order = (
             SELECT MIN(step_order) FROM kb_article_approvals pending
             WHERE pending.article_id = kaa.article_id
               AND pending.status = 'pending'
           ))
        +
        ${groupOnly ? '0' : `(SELECT COUNT(*) FROM request_tasks rt
         WHERE rt.tenant_id = current_tenant_id()
           AND rt.task_type = 'approval'
           AND rt.status = 'in_progress'
           AND rt.assigned_to = current_user_id())`}
        +
        ${groupOnly ? '0' : `(SELECT COUNT(*) FROM request_tasks rt
         JOIN requests r ON r.id = rt.request_id
                       AND r.tenant_id = current_tenant_id()
         JOIN users subject_u ON subject_u.id = COALESCE(r.requested_for, r.requester_id)
         WHERE rt.tenant_id = current_tenant_id()
           AND rt.task_type = 'approval'
           AND rt.status = 'in_progress'
           AND rt.assigned_to IS NULL
           AND rt.assigned_group_id IS NULL
           AND subject_u.manager_id = current_user_id()
           AND COALESCE(r.requested_for, r.requester_id) <> current_user_id())`}
        +
        (SELECT COUNT(*) FROM request_tasks rt
         JOIN assignment_group_members agm
           ON agm.group_id = rt.assigned_group_id
          AND agm.tenant_id = current_tenant_id()
          AND agm.user_id = current_user_id()
         WHERE rt.tenant_id = current_tenant_id()
           AND rt.task_type = 'approval'
           AND rt.status = 'in_progress'
           AND rt.assigned_group_id IS NOT NULL
           AND (rt.assigned_to IS NULL OR rt.assigned_to = current_user_id()))
      )::int AS count
    `,
  );
  return Number(result.rows[0]?.count ?? 0);
}
