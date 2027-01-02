/* SPDX-License-Identifier: AGPL-3.0-only */
export interface KnowledgeBase {
  id: string;
  name: string;
  description: string | null;
  owner_id: string | null;
  audience_company_id: string | null;
  audience_company_name?: string | null;
  read_group_id: string | null;
  contribute_group_id: string | null;
  read_group_name?: string | null;
  contribute_group_name?: string | null;
  can_contribute?: boolean;
  is_active: boolean;
}

export interface KnowledgeCategoryTranslation {
  locale: string;
  name?: string | null;
  description?: string | null;
}

export interface KnowledgeCategory {
  id: string;
  name: string;
  description: string | null;
  parent_id?: string | null;
  parent_name?: string | null;
  knowledge_base_id?: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  translations?: KnowledgeCategoryTranslation[];
}

export interface KnowledgeApprovalWorkflow {
  id: string;
  name: string;
  category_id: string | null;
  knowledge_base_id?: string | null;
  knowledge_base_name?: string | null;
  category_name?: string;
  steps: { step_order: number; assignment_group_id: string }[];
  is_active: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface KnowledgeArticleTranslation {
  locale: string;
  title?: string | null;
  content?: string | null;
}

export interface KnowledgeArticle {
  id: string;
  number: string;
  title: string;
  content: string;
  translations?: KnowledgeArticleTranslation[];
  category_id: string | null;
  category_name?: string;
  assignment_group_id?: string | null;
  assignment_group_name?: string | null;
  knowledge_base_id?: string | null;
  knowledge_base_name?: string | null;
  owner_group_id?: string | null;
  owner_group_name?: string | null;
  valid_to?: string | null;
  template_key?: string | null;
  is_featured?: boolean;
  can_contribute?: boolean;
  root_article_id?: string | null;
  previous_version_id?: string | null;
  version_no?: number;
  status: 'draft' | 'review' | 'published' | 'retired' | 'outdated';
  author_id: string | null;
  author_name?: string;
  view_count: number;
  meta_data: Record<string, unknown>;
  pending_approval_count?: number;
  created_at: string;
  updated_at: string;
}

export interface KnowledgeArticleApproval {
  id: string;
  article_id: string;
  step_order: number;
  assignment_group_id: string;
  assignment_group_name?: string;
  status: 'pending' | 'approved' | 'rejected';
  decided_by: string | null;
  decided_by_name?: string;
  decided_at: string | null;
  notes: string | null;
}

export interface KnowledgeFeedback {
  id: string;
  article_id: string;
  kind: 'comment' | 'flag';
  body: string;
  status: 'open' | 'resolved';
  user_name?: string | null;
  number?: string;
  title?: string;
  created_at: string;
}

export interface KnowledgeGap {
  id: string;
  source: 'search' | 'incident' | 'manual';
  title: string;
  description: string | null;
  query: string | null;
  incident_id: string | null;
  incident_number?: string | null;
  article_id: string | null;
  article_number?: string | null;
  status: 'open' | 'in_progress' | 'closed';
  created_at: string;
}

export interface KnowledgeUsage {
  by_status: Array<{ status: string; count: number }>;
  views: number;
  unviewed_published: number;
  helpful: number;
  not_helpful: number;
  open_gaps: number;
  searches_30d: number;
  empty_searches_30d: number;
}

export interface KnowledgeArticleDetail extends KnowledgeArticle {
  approvals: KnowledgeArticleApproval[];
  versions?: Array<{ id: string; number: string; status: string; version_no: number; updated_at: string }>;
  feedback?: KnowledgeFeedback[];
}

export interface KnowledgeIncidentResolution {
  incident_id: string;
  kb_id: string;
  kb_number: string;
  kb_title: string;
  kb_status: string;
  resolved_by: string | null;
  resolved_by_name?: string;
  applied_at: string;
}

export interface KnowledgeSuggestion {
  id: string;
  number: string;
  title: string;
  excerpt: string;
  category_id: string | null;
  category_name?: string | null;
  updated_at: string;
  view_count: number;
  resolution_count: number;
  suggestion_score: number;
}

export interface KbArticleRatingSummary {
  thumbs_up: number;
  thumbs_down: number;
  my_rating: 1 | -1 | null;
}
