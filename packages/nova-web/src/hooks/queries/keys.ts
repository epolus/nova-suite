/* SPDX-License-Identifier: AGPL-3.0-only */

export const queryKeys = {
  reference: {
    all: ['reference'] as const,
    assignmentGroups: () => [...queryKeys.reference.all, 'assignment-groups'] as const,
    incidentServices: () => [...queryKeys.reference.all, 'incident-services'] as const,
    incidentCategories: () => [...queryKeys.reference.all, 'incident-categories'] as const,
    incidentResolutionCodes: () => [...queryKeys.reference.all, 'incident-resolution-codes'] as const,
    users: () => [...queryKeys.reference.all, 'users'] as const,
    cmdbItems: (params: Record<string, string>, page: number, limit: number) =>
      [...queryKeys.reference.all, 'cmdb-items', params, page, limit] as const,
    problemPicker: () => [...queryKeys.reference.all, 'problem-picker'] as const,
  },
  incidents: {
    all: ['incidents'] as const,
    lists: () => [...queryKeys.incidents.all, 'list'] as const,
    list: (params: Record<string, string>, page: number, limit: number) =>
      [...queryKeys.incidents.lists(), params, page, limit] as const,
    details: () => [...queryKeys.incidents.all, 'detail'] as const,
    detail: (id: string) => [...queryKeys.incidents.details(), id] as const,
    journal: (id: string) => [...queryKeys.incidents.detail(id), 'journal'] as const,
    emails: (id: string) => [...queryKeys.incidents.detail(id), 'emails'] as const,
    nav: (id: string, params: Record<string, string>) => [...queryKeys.incidents.detail(id), 'nav', params] as const,
    linkedProblems: (id: string) => [...queryKeys.incidents.detail(id), 'linked-problems'] as const,
    assignmentGroups: () => [...queryKeys.incidents.all, 'assignment-groups'] as const,
    callers: () => [...queryKeys.incidents.all, 'callers'] as const,
  },
  requests: {
    all: ['requests'] as const,
    lists: () => [...queryKeys.requests.all, 'list'] as const,
    list: (params: Record<string, string>, page: number, limit: number) =>
      [...queryKeys.requests.lists(), params, page, limit] as const,
    details: () => [...queryKeys.requests.all, 'detail'] as const,
    detail: (id: string) => [...queryKeys.requests.details(), id] as const,
    tasks: (id: string) => [...queryKeys.requests.detail(id), 'tasks'] as const,
  },
  problems: {
    all: ['problems'] as const,
    lists: () => [...queryKeys.problems.all, 'list'] as const,
    list: (params: Record<string, string>, page: number, limit: number) =>
      [...queryKeys.problems.lists(), params, page, limit] as const,
    details: () => [...queryKeys.problems.all, 'detail'] as const,
    detail: (id: string) => [...queryKeys.problems.details(), id] as const,
  },
  changes: {
    all: ['changes'] as const,
    lists: () => [...queryKeys.changes.all, 'list'] as const,
    list: (params: Record<string, string>, page: number, limit: number) =>
      [...queryKeys.changes.lists(), params, page, limit] as const,
    details: () => [...queryKeys.changes.all, 'detail'] as const,
    detail: (id: string) => [...queryKeys.changes.details(), id] as const,
  },
  cart: {
    all: ['cart'] as const,
  },
  workbench: {
    all: ['workbench'] as const,
    queue: (bucket: string, search: string) => [...queryKeys.workbench.all, 'queue', bucket, search] as const,
    resolve: (numbers: readonly string[]) => [...queryKeys.workbench.all, 'resolve', numbers] as const,
  },
  serviceHealth: {
    all: ['service-health'] as const,
    list: (params: Record<string, string>) => [...queryKeys.serviceHealth.all, 'list', params] as const,
    detail: (id: string, companyId: string, assignmentGroupId: string) =>
      [...queryKeys.serviceHealth.all, 'detail', id, companyId, assignmentGroupId] as const,
  },
  majorIncidents: {
    all: ['major-incidents'] as const,
    lists: () => [...queryKeys.majorIncidents.all, 'list'] as const,
    list: (params: Record<string, string>, page: number, limit: number) =>
      [...queryKeys.majorIncidents.lists(), params, page, limit] as const,
    activeBanner: () => [...queryKeys.majorIncidents.all, 'active-banner'] as const,
    detail: (id: string) => [...queryKeys.majorIncidents.all, 'detail', id] as const,
  },
} as const;
