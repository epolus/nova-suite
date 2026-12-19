/* SPDX-License-Identifier: AGPL-3.0-only */
import type { CreateProblemInput, ProblemLifecycleInput, UpdateProblemInput } from '@nova-suite/shared/schemas';
import { request } from '../http';
import type {
  AssignmentGroupItem,
  KnownError,
  Pagination,
  Problem,
  ProblemChangeLink,
  ProblemIncidentLink,
  ProblemJournalEntry,
  ProblemTask,
  RecurrenceCandidate,
} from '../types';

export const problems = {
  list: (params: Record<string, string> = {}, page = 1, limit = 20) => {
    const qs = new URLSearchParams({ page: String(page), limit: String(limit), ...params });
    return request<{ problems: Problem[]; pagination: Pagination }>(`/problems?${qs}`);
  },
  taskQueue: (params: Record<string, string> = {}, page = 1, limit = 20) => {
    const qs = new URLSearchParams({ page: String(page), limit: String(limit), ...params });
    return request<{ tasks: Array<ProblemTask & { problem_number?: string; problem_title?: string }>; pagination: Pagination }>(`/problems/tasks?${qs}`);
  },
  get: (id: string) => request<Problem>(`/problems/${id}`),
  create: (data: CreateProblemInput) =>
    request<Problem>('/problems', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: UpdateProblemInput) =>
    request<Problem>(`/problems/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  lifecycle: (id: string, data: ProblemLifecycleInput) =>
    request<Problem>(`/problems/${id}/lifecycle`, { method: 'POST', body: JSON.stringify(data) }),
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
    urgency?: Problem['urgency'];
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
  copyTaskAnalysis: (problemId: string, taskId: string) =>
    request<Problem>(`/problems/${problemId}/tasks/${taskId}/copy-analysis`, { method: 'POST', body: '{}' }),
  knownErrors: (problemId: string) =>
    request<{ known_errors: KnownError[] }>(`/problems/${problemId}/known-errors`),
  knownErrorDatabase: (params: { q?: string; active?: boolean } = {}) => {
    const qs = new URLSearchParams();
    if (params.q) qs.set('q', params.q);
    if (params.active === false) qs.set('active', 'false');
    return request<{ known_errors: KnownError[] }>(`/problems/known-errors${qs.size ? `?${qs}` : ''}`);
  },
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
  journal: (problemId: string) =>
    request<{ entries: ProblemJournalEntry[] }>(`/problems/${problemId}/journal`),
  addJournal: (problemId: string, data: { entry_type?: 'comment' | 'work_note'; content: string; is_customer_visible?: boolean }) =>
    request<ProblemJournalEntry>(`/problems/${problemId}/journal`, { method: 'POST', body: JSON.stringify(data) }),
  communicateWorkaround: (problemId: string) =>
    request<{ incident_count: number }>(`/problems/${problemId}/communicate-workaround`, { method: 'POST', body: '{}' }),
  communicateFix: (problemId: string) =>
    request<{ incident_count: number }>(`/problems/${problemId}/communicate-fix`, { method: 'POST', body: '{}' }),
  changes: (problemId: string) =>
    request<{ changes: ProblemChangeLink[] }>(`/problems/${problemId}/changes`),
  createChange: (problemId: string, kind: 'normal' | 'emergency' = 'normal') =>
    request<{ id: string; number: string }>(`/problems/${problemId}/changes`, {
      method: 'POST',
      body: JSON.stringify({ kind }),
    }),
  byCi: (ciId: string) => request<{ problems: Problem[] }>(`/problems/by-ci/${ciId}`),
};
