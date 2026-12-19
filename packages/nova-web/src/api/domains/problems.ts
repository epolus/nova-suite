/* SPDX-License-Identifier: AGPL-3.0-only */
import type { CreateProblemInput, UpdateProblemInput } from '@nova-suite/shared/schemas';
import { request } from '../http';
import type {
  AssignmentGroupItem,
  KnownError,
  Pagination,
  Problem,
  ProblemIncidentLink,
  ProblemTask,
  RecurrenceCandidate,
} from '../types';

export const problems = {
  list: (params: Record<string, string> = {}, page = 1, limit = 20) => {
    const qs = new URLSearchParams({ page: String(page), limit: String(limit), ...params });
    return request<{ problems: Problem[]; pagination: Pagination }>(`/problems?${qs}`);
  },
  get: (id: string) => request<Problem>(`/problems/${id}`),
  create: (data: CreateProblemInput) =>
    request<Problem>('/problems', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: UpdateProblemInput) =>
    request<Problem>(`/problems/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  nav: (currentId: string, params: Record<string, string> = {}) => {
    const qs = new URLSearchParams({ current: currentId, ...params });
    return request<{ prev_id: string | null; next_id: string | null }>(`/problems/nav?${qs}`);
  },
  assignmentGroups: () => request<{ assignment_groups: AssignmentGroupItem[] }>('/problems/assignment-groups'),
  searchIncidents: (q: string) =>
    request<{ incidents: Array<{ id: string; number: string; title: string; status: string }> }>(`/problems/incidents/search?q=${encodeURIComponent(q)}`),
  recurrenceCandidates: (params: { threshold?: number; similarity?: number } = {}) => {
    const qs = new URLSearchParams();
    if (params.threshold !== undefined) qs.set('threshold', String(params.threshold));
    if (params.similarity !== undefined) qs.set('similarity', String(params.similarity));
    return request<{ candidates: RecurrenceCandidate[]; threshold: number; similarity: number; scanned_at: string | null }>(
      `/problems/incidents/recurrence-candidates${qs.size ? `?${qs}` : ''}`,
    );
  },
  createFromRecurringIncidents: (data: {
    incident_ids: string[];
    assignment_group_id: string;
    title?: string;
    description?: string;
    priority?: Problem['priority'];
    impact?: Problem['impact'];
    category?: string | null;
    affected_ci?: string | null;
  }) =>
    request<Problem & { linked_incident_ids: string[] }>('/problems/from-recurring-incidents', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  linkedIncidents: (problemId: string) =>
    request<{ incidents: ProblemIncidentLink[] }>(`/problems/${problemId}/incidents`),
  linkIncident: (problemId: string, incidentId: string, relationshipType = 'caused_by') =>
    request<{ success: boolean }>(`/problems/${problemId}/incidents`, {
      method: 'POST',
      body: JSON.stringify({ incident_id: incidentId, relationship_type: relationshipType }),
    }),
  unlinkIncident: (problemId: string, incidentId: string) =>
    request<{ success: boolean }>(`/problems/${problemId}/incidents/${incidentId}`, { method: 'DELETE' }),
  tasks: (problemId: string) =>
    request<{ tasks: ProblemTask[] }>(`/problems/${problemId}/tasks`),
  createTask: (problemId: string, data: Partial<ProblemTask>) =>
    request<ProblemTask>(`/problems/${problemId}/tasks`, { method: 'POST', body: JSON.stringify(data) }),
  updateTask: (problemId: string, taskId: string, data: Partial<ProblemTask>) =>
    request<ProblemTask>(`/problems/${problemId}/tasks/${taskId}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteTask: (problemId: string, taskId: string) =>
    request<{ success: boolean }>(`/problems/${problemId}/tasks/${taskId}`, { method: 'DELETE' }),
  knownErrors: (problemId: string) =>
    request<{ known_errors: KnownError[] }>(`/problems/${problemId}/known-errors`),
  createKnownError: (problemId: string, data: Partial<KnownError>) =>
    request<KnownError>(`/problems/${problemId}/known-errors`, { method: 'POST', body: JSON.stringify(data) }),
  updateKnownError: (problemId: string, knownErrorId: string, data: Partial<KnownError>) =>
    request<KnownError>(`/problems/${problemId}/known-errors/${knownErrorId}`, { method: 'PATCH', body: JSON.stringify(data) }),
  createKnownErrorKnowledge: (problemId: string, knownErrorId: string) =>
    request<{ id: string; number: string }>(`/problems/${problemId}/known-errors/${knownErrorId}/create-knowledge`, { method: 'POST', body: '{}' }),
  linkKnownErrorKbArticle: (problemId: string, knownErrorId: string, kbArticleId: string) =>
    request<KnownError>(`/problems/${problemId}/known-errors/${knownErrorId}/kb-article`, {
      method: 'POST',
      body: JSON.stringify({ kb_article_id: kbArticleId }),
    }),
  unlinkKnownErrorKbArticle: (problemId: string, knownErrorId: string) =>
    request<KnownError>(`/problems/${problemId}/known-errors/${knownErrorId}/kb-article`, { method: 'DELETE' }),
  byCi: (ciId: string) => request<{ problems: Problem[] }>(`/problems/by-ci/${ciId}`),
};
