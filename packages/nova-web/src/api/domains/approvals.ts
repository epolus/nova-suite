/* SPDX-License-Identifier: AGPL-3.0-only */
import { request } from '../http';
import type { PendingApproval } from '../types';

export const approvals = {
  pendingCount: (scope?: 'me' | 'group') =>
    request<{ count: number }>(scope === 'group' ? '/approvals/pending-count?scope=group' : '/approvals/pending-count'),
  list: (scope?: 'me' | 'group') =>
    request<{ approvals: PendingApproval[] }>(scope === 'group' ? '/approvals?scope=group' : '/approvals'),
};
