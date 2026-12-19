/* SPDX-License-Identifier: AGPL-3.0-only */

export type TodoScope = 'me' | 'group';

export type TodoTabKey =
  | 'incidents'
  | 'tasks'
  | 'changes'
  | 'changeTasks'
  | 'approvals'
  | 'problems'
  | 'problemTasks'
  | 'majorIncidents'
  | 'improvements'
  | 'releases';

export interface TodoScopeConfig {
  scope: TodoScope;
  storageKey: string;
  presetsKey: string;
  defaultCols: string[];
  incidentFilter: Record<string, string>;
  requestTaskFilter: Record<string, string>;
  changeFilter: Record<string, string>;
  changeTaskFilter: Record<string, string>;
  problemFilter: Record<string, string>;
  problemTaskFilter: Record<string, string>;
  majorIncidentFilter: Record<string, string>;
  improvementFilter: Record<string, string>;
  releaseFilter: Record<string, string>;
}

export const TODO_SCOPE_ME: TodoScopeConfig = {
  scope: 'me',
  storageKey: 'my_todo',
  presetsKey: 'nova_filter_presets_my_todo_incidents',
  defaultCols: ['number', 'title', 'priority', 'status', 'assignment_group_name', 'sla', 'updated_at'],
  incidentFilter: { assigned_to_me: 'true' },
  requestTaskFilter: { assigned_to_me: 'true', exclude_approvals: 'true' },
  changeFilter: { assigned_to_me: 'true' },
  changeTaskFilter: { assigned_to_me: 'true' },
  problemFilter: { assigned_to_me: 'true' },
  problemTaskFilter: { assigned_to_me: 'true' },
  majorIncidentFilter: { participant_me: 'true', status_not_in: 'resolved,cancelled' },
  improvementFilter: { owner_me: 'true' },
  releaseFilter: { owner_me: 'true' },
};

export const TODO_SCOPE_GROUP: TodoScopeConfig = {
  scope: 'group',
  storageKey: 'my_groups',
  presetsKey: 'nova_filter_presets_my_groups_incidents',
  defaultCols: ['number', 'title', 'priority', 'status', 'assigned_to_name', 'assignment_group_name', 'sla', 'updated_at'],
  incidentFilter: { my_groups: 'true' },
  requestTaskFilter: { my_groups: 'true', exclude_approvals: 'true' },
  changeFilter: { my_groups: 'true' },
  changeTaskFilter: { my_groups: 'true' },
  problemFilter: { my_groups: 'true' },
  problemTaskFilter: { my_groups: 'true' },
  majorIncidentFilter: { my_groups: 'true', status_not_in: 'resolved,cancelled' },
  improvementFilter: {},
  releaseFilter: {},
};
