/* SPDX-License-Identifier: AGPL-3.0-only */
import { request } from '../http';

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

export const todo = {
  summary: (scope: 'me' | 'group' = 'me') =>
    request<TodoSummary>(`/todo/summary?scope=${scope}`),
};
