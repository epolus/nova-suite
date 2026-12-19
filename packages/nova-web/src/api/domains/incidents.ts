/* SPDX-License-Identifier: AGPL-3.0-only */
import type {
  AddJournalEntryInput,
  CreateIncidentInput,
  IncidentLinkMajorIncidentInput,
  UpdateIncidentInput,
} from '@nova-suite/shared/schemas';
import { request } from '../http';
import type { AssignmentGroupItem, CorrelationHint, Incident, IncidentAiSuggestion, IncidentCategory, IncidentEmail, IncidentProblemLink, IncidentResolutionCode, IncidentStats, JournalEntry, KnownErrorSuggestion, Pagination, ServiceListItem, SimilarIncident, UserListItem } from '../types';

export const incidents = {
  list: (params: Record<string, string> = {}, page = 1, limit = 20) => {
    const qs = new URLSearchParams({ page: String(page), limit: String(limit), ...params });
    return request<{ incidents: Incident[]; pagination: Pagination }>(`/incidents?${qs}`);
  },
  get: (id: string) => request<Incident>(`/incidents/${id}`),
  create: (data: CreateIncidentInput) =>
    request<Incident>('/incidents', { method: 'POST', body: JSON.stringify(data) }),
  createEss: (data: CreateIncidentInput) =>
    request<Incident>('/incidents/ess', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: UpdateIncidentInput) =>
    request<Incident>(`/incidents/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  journal: (id: string) => request<{ entries: JournalEntry[] }>(`/incidents/${id}/journal`),
  emails: (id: string) => request<{ emails: IncidentEmail[] }>(`/incidents/${id}/emails`),
  addJournal: (id: string, data: AddJournalEntryInput) =>
    request<JournalEntry>(`/incidents/${id}/journal`, { method: 'POST', body: JSON.stringify(data) }),
  nav: (currentId: string, params: Record<string, string> = {}) => {
    const qs = new URLSearchParams({ current: currentId, ...params });
    return request<{ prev_id: string | null; next_id: string | null }>(`/incidents/nav?${qs}`);
  },
  callers: () => request<{ users: UserListItem[] }>('/incidents/callers'),
  services: () => request<{ services: ServiceListItem[] }>('/incidents/services'),
  companies: () => request<{ companies: Array<{ id: string; name: string }> }>('/incidents/companies'),
  linkedProblems: (incidentId: string) =>
    request<{ problems: IncidentProblemLink[] }>(`/incidents/${incidentId}/problems`),
  relateProblem: (incidentId: string, problemId: string, relationshipType = 'related_to') =>
    request<{ success: boolean }>(`/incidents/${incidentId}/problems`, {
      method: 'POST',
      body: JSON.stringify({ problem_id: problemId, relationship_type: relationshipType }),
    }),
  unrelateProblem: (incidentId: string, problemId: string) =>
    request<{ success: boolean }>(`/incidents/${incidentId}/problems/${problemId}`, { method: 'DELETE' }),
  similar: (id: string, params: { limit?: number } = {}) => {
    const qs = new URLSearchParams();
    if (params.limit !== undefined) qs.set('limit', String(params.limit));
    return request<{ incidents: SimilarIncident[] }>(`/incidents/${id}/similar${qs.size ? `?${qs}` : ''}`);
  },
  correlations: (id: string) =>
    request<{ hints: CorrelationHint[] }>(`/incidents/${id}/correlations`),
  knownErrors: (id: string) =>
    request<{ known_errors: KnownErrorSuggestion[] }>(`/incidents/${id}/known-errors`),
  knownErrorsByContext: (params: { configuration_item_id?: string; service_id?: string } = {}) => {
    const qs = new URLSearchParams();
    if (params.configuration_item_id) qs.set('configuration_item_id', params.configuration_item_id);
    if (params.service_id) qs.set('service_id', params.service_id);
    return request<{ known_errors: KnownErrorSuggestion[] }>(`/incidents/known-errors-by-context?${qs}`);
  },
  similarByText: (params: { title?: string; description?: string; limit?: number } = {}) => {
    const qs = new URLSearchParams();
    if (params.title) qs.set('title', params.title);
    if (params.description) qs.set('description', params.description);
    if (params.limit !== undefined) qs.set('limit', String(params.limit));
    return request<{ incidents: SimilarIncident[] }>(`/incidents/similar-by-text?${qs}`);
  },
  assignmentGroups: () => request<{ assignment_groups: AssignmentGroupItem[] }>('/incidents/assignment-groups'),
  categories: (params: { includeInactive?: boolean } = {}) => {
    const qs = new URLSearchParams();
    if (params.includeInactive) qs.set('include_inactive', 'true');
    return request<{ categories: IncidentCategory[] }>(
      `/incidents/categories${qs.size ? `?${qs}` : ''}`,
    );
  },
  resolutionCodes: (params: { includeInactive?: boolean } = {}) => {
    const qs = new URLSearchParams();
    if (params.includeInactive) qs.set('include_inactive', 'true');
    return request<{ resolution_codes: IncidentResolutionCode[] }>(
      `/incidents/resolution-codes${qs.size ? `?${qs}` : ''}`,
    );
  },
  bulkUpdate: (ids: string[], action: string, value?: string, extras?: { resolution_notes?: string; resolution_code_id?: string }) =>
    request<{ success: boolean; updated: number }>('/incidents/bulk', {
      method: 'PATCH',
      body: JSON.stringify({ ids, action, value, ...extras }),
    }),
  templates: () => request<{ templates: Array<{
    id: string;
    name: string;
    title?: string | null;
    description?: string | null;
    impact?: string | null;
    urgency?: string | null;
    category_id?: string | null;
    service_id?: string | null;
    configuration_item_id?: string | null;
    assignment_group_id?: string | null;
    opened_via?: string | null;
  }> }>('/incidents/templates'),
  watchers: (id: string) => request<{ watchers: Array<{ user_id: string; list_type: string; display_name: string }> }>(`/incidents/${id}/watchers`),
  addWatcher: (id: string, user_id: string, list_type: 'watch' | 'work_notes' = 'watch') =>
    request(`/incidents/${id}/watchers`, { method: 'POST', body: JSON.stringify({ user_id, list_type }) }),
  removeWatcher: (id: string, user_id: string, list_type: 'watch' | 'work_notes' = 'watch') =>
    request(`/incidents/${id}/watchers/${user_id}?list_type=${encodeURIComponent(list_type)}`, { method: 'DELETE' }),
  tasks: (id: string) => request<{ tasks: Array<{ id: string; number: string; title: string; status: string }> }>(`/incidents/${id}/tasks`),
  createTask: (id: string, data: { title: string; assignment_group_id?: string }) =>
    request(`/incidents/${id}/tasks`, { method: 'POST', body: JSON.stringify(data) }),
  updateTask: (id: string, taskId: string, data: Record<string, unknown>) =>
    request(`/incidents/${id}/tasks/${taskId}`, { method: 'PATCH', body: JSON.stringify(data) }),
  children: (id: string) => request<{ incidents: Incident[] }>(`/incidents/${id}/children`),
  sameCaller: (id: string) => request<{ incidents: Incident[] }>(`/incidents/${id}/same-caller`),
  copy: (id: string, asChild = false) =>
    request<Incident>(`/incidents/${id}/copy`, { method: 'POST', body: JSON.stringify({ as_child: asChild }) }),
  createProblem: (id: string) => request<{ id: string; number: string }>(`/incidents/${id}/create-problem`, { method: 'POST', body: '{}' }),
  createChange: (id: string) => request<{ id: string; number: string }>(`/incidents/${id}/create-change`, { method: 'POST', body: '{}' }),
  communicateProblem: (id: string, problemId: string) =>
    request(`/incidents/${id}/communicate-problem/${problemId}`, { method: 'POST', body: '{}' }),
  createKnowledge: (id: string) => request<{ id: string; number: string }>(`/incidents/${id}/create-knowledge`, { method: 'POST', body: '{}' }),
  stats: () => request<IncidentStats>('/incidents/stats'),
  byCi: (ciId: string) => request<{ incidents: Incident[] }>(`/incidents/by-ci/${ciId}`),
  linkMajorIncident: (incidentId: string, body: IncidentLinkMajorIncidentInput) =>
    request<{ success: boolean; major_incident_id: string }>(`/incidents/${incidentId}/link-major-incident`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  aiSuggestions: (id: string) =>
    request<{ suggestions: IncidentAiSuggestion[] }>(`/incidents/${id}/ai-suggestions`),
  acceptAiSuggestion: (incidentId: string, suggestionId: string) =>
    request<{ suggestion_id: string; status: string; incident: Incident }>(
      `/incidents/${incidentId}/ai-suggestions/${suggestionId}/accept`,
      { method: 'POST', body: JSON.stringify({}) },
    ),
  rejectAiSuggestion: (incidentId: string, suggestionId: string) =>
    request<{ suggestion_id: string; status: string }>(
      `/incidents/${incidentId}/ai-suggestions/${suggestionId}/reject`,
      { method: 'POST', body: JSON.stringify({}) },
    ),
};
