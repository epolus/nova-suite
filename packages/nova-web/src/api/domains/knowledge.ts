/* SPDX-License-Identifier: AGPL-3.0-only */
import { request } from '../http';
import { currentUiLocale, withUiLocale } from '../localeQuery';
import type { AssignmentGroupItem, KbArticleRatingSummary, KnowledgeApprovalWorkflow, KnowledgeArticle, KnowledgeArticleDetail, KnowledgeArticleTranslation, KnowledgeBase, KnowledgeCategory, KnowledgeCategoryTranslation, KnowledgeFeedback, KnowledgeGap, KnowledgeIncidentResolution, KnowledgeSuggestion, KnowledgeUsage } from '../types';

function withKnowledgeLocale(path: string, extra: Record<string, string> = {}): string {
  const qs = new URLSearchParams(extra);
  qs.set('locale', currentUiLocale());
  return `${path}${path.includes('?') ? '&' : '?'}${qs}`;
}

export const knowledge = {
  bases: () => request<{ bases: KnowledgeBase[] }>('/knowledge/bases'),
  createBase: (data: Partial<KnowledgeBase>) =>
    request<{ id: string }>('/knowledge/bases', { method: 'POST', body: JSON.stringify(data) }),
  updateBase: (id: string, data: Partial<KnowledgeBase>) =>
    request<{ success: boolean }>(`/knowledge/bases/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  templates: () => request<{ templates: Array<{ key: string; content: string }> }>('/knowledge/templates'),
  categories: (params: Record<string, string> = {}) => {
    const qs = new URLSearchParams(params);
    if (!qs.has('include_translations')) qs.set('locale', currentUiLocale());
    return request<{ categories: KnowledgeCategory[] }>(`/knowledge/categories${qs.size ? `?${qs}` : ''}`);
  },
  createCategory: (data: { name: string; description?: string | null; parent_id?: string | null; is_active?: boolean; knowledge_base_id?: string | null; translations?: KnowledgeCategoryTranslation[] }) =>
    request<{ id: string }>('/knowledge/categories', { method: 'POST', body: JSON.stringify(data) }),
  updateCategory: (id: string, data: Partial<KnowledgeCategory> & { translations?: KnowledgeCategoryTranslation[] }) =>
    request<{ success: boolean }>(`/knowledge/categories/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteCategory: (id: string) =>
    request<{ success: boolean }>(`/knowledge/categories/${id}`, { method: 'DELETE' }),
  assignmentGroups: () => request<{ assignment_groups: AssignmentGroupItem[] }>('/knowledge/assignment-groups'),
  workflows: () => request<{ workflows: KnowledgeApprovalWorkflow[] }>('/knowledge/workflows'),
  createWorkflow: (data: Partial<KnowledgeApprovalWorkflow>) =>
    request<{ id: string }>('/knowledge/workflows', { method: 'POST', body: JSON.stringify(data) }),
  updateWorkflow: (id: string, data: Partial<KnowledgeApprovalWorkflow>) =>
    request<{ success: boolean }>(`/knowledge/workflows/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteWorkflow: (id: string) =>
    request<{ success: boolean }>(`/knowledge/workflows/${id}`, { method: 'DELETE' }),
  articles: (params: Record<string, string> = {}) => {
    const qs = new URLSearchParams(params);
    qs.set('locale', currentUiLocale());
    return request<{
      articles: KnowledgeArticle[];
      total: number;
      category_counts?: Record<string, number>;
      uncategorized_count?: number;
    }>(`/knowledge/articles?${qs}`);
  },
  article: (id: string, options?: { includeTranslations?: boolean }) =>
    request<KnowledgeArticleDetail>(
      withKnowledgeLocale(`/knowledge/articles/${id}`, options?.includeTranslations ? { include_translations: 'true' } : {}),
    ),
  createArticle: (data: Partial<KnowledgeArticle> & { translations?: KnowledgeArticleTranslation[] }) =>
    request<{ id: string }>('/knowledge/articles', { method: 'POST', body: JSON.stringify(data) }),
  updateArticle: (id: string, data: Partial<KnowledgeArticle> & { translations?: KnowledgeArticleTranslation[] }) =>
    request<{ success: boolean }>(`/knowledge/articles/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  newVersion: (id: string) =>
    request<{ id: string }>(`/knowledge/articles/${id}/new-version`, { method: 'POST', body: JSON.stringify({}) }),
  submitForReview: (id: string) =>
    request<{ success: boolean; status: string }>(`/knowledge/articles/${id}/submit`, { method: 'POST', body: JSON.stringify({}) }),
  recall: (id: string) =>
    request<{ success: boolean }>(`/knowledge/articles/${id}/recall`, { method: 'POST', body: JSON.stringify({}) }),
  retire: (id: string) =>
    request<{ success: boolean }>(`/knowledge/articles/${id}/retire`, { method: 'POST', body: JSON.stringify({}) }),
  republish: (id: string) =>
    request<{ success: boolean }>(`/knowledge/articles/${id}/republish`, { method: 'POST', body: JSON.stringify({}) }),
  addFeedback: (id: string, data: { kind: 'comment' | 'flag'; body: string }) =>
    request<{ id: string }>(`/knowledge/articles/${id}/feedback`, { method: 'POST', body: JSON.stringify(data) }),
  feedbackQueue: () => request<{ feedback: KnowledgeFeedback[] }>('/knowledge/feedback'),
  resolveFeedback: (id: string) =>
    request<{ success: boolean }>(`/knowledge/feedback/${id}/resolve`, { method: 'POST', body: JSON.stringify({}) }),
  gaps: (status?: string) => request<{ gaps: KnowledgeGap[] }>(`/knowledge/gaps${status ? `?status=${status}` : ''}`),
  createGap: (data: { title: string; description?: string; source?: string; incident_id?: string }) =>
    request<{ id: string }>('/knowledge/gaps', { method: 'POST', body: JSON.stringify(data) }),
  updateGap: (id: string, data: Partial<KnowledgeGap>) =>
    request<{ success: boolean }>(`/knowledge/gaps/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  articleFromGap: (id: string) =>
    request<{ id: string }>(`/knowledge/gaps/${id}/article`, { method: 'POST', body: JSON.stringify({}) }),
  usage: () => request<KnowledgeUsage>('/knowledge/usage'),
  runbooks: () => request<{ runbooks: Array<Record<string, unknown>> }>(withUiLocale('/knowledge/runbooks')),
  saveRunbook: (data: { service_id: string; kb_article_id: string }) =>
    request<{ id: string }>('/knowledge/runbooks', { method: 'POST', body: JSON.stringify(data) }),
  deleteRunbook: (id: string) =>
    request<{ success: boolean }>(`/knowledge/runbooks/${id}`, { method: 'DELETE' }),
  decideApproval: (articleId: string, approvalId: string, decision: 'approved' | 'rejected', notes?: string) =>
    request<{ success: boolean }>(`/knowledge/articles/${articleId}/approvals/${approvalId}/decision`, {
      method: 'POST',
      body: JSON.stringify({ decision, notes }),
    }),
  incidentResolutions: (incidentId: string) =>
    request<{ resolutions: KnowledgeIncidentResolution[] }>(withUiLocale(`/knowledge/incidents/${incidentId}/resolutions`)),
  linkIncidentResolution: (incidentId: string, kbId: string) =>
    request<{ success: boolean }>(`/knowledge/incidents/${incidentId}/resolutions`, {
      method: 'POST',
      body: JSON.stringify({ kb_id: kbId }),
    }),
  suggestionsForIncident: (incidentId: string, params: { limit?: number } = {}) => {
    const qs = new URLSearchParams();
    if (params.limit !== undefined) qs.set('limit', String(params.limit));
    qs.set('locale', currentUiLocale());
    return request<{ articles: KnowledgeSuggestion[] }>(`/knowledge/incidents/${incidentId}/suggestions?${qs}`);
  },
  suggestionsByText: (params: { title?: string; description?: string; category?: string; limit?: number } = {}) => {
    const qs = new URLSearchParams();
    if (params.title) qs.set('title', params.title);
    if (params.description) qs.set('description', params.description);
    if (params.category) qs.set('category', params.category);
    if (params.limit !== undefined) qs.set('limit', String(params.limit));
    qs.set('locale', currentUiLocale());
    return request<{ articles: KnowledgeSuggestion[] }>(`/knowledge/suggestions-by-text?${qs}`);
  },
  ratings: (id: string) => request<KbArticleRatingSummary>(`/knowledge/articles/${id}/ratings`),
  rate: (id: string, rating: 1 | -1 | null, comment?: string) =>
    request<KbArticleRatingSummary>(`/knowledge/articles/${id}/rate`, {
      method: 'POST',
      body: JSON.stringify({ rating, comment }),
    }),
};
