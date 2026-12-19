/* SPDX-License-Identifier: AGPL-3.0-only */
export interface Incident {
  id: string;
  number: string;
  request_id: string | null;
  title: string;
  description: string | null;
  status: string;
  impact: string;
  urgency: string;
  priority: number;
  assigned_to: string | null;
  assignment_group_id: string | null;
  caller_id: string | null;
  contact_info: string | null;
  service_id: string | null;
  configuration_item_id: string | null;
  category: string | null;
  subcategory: string | null;
  category_id?: string | null;
  closure_category_id?: string | null;
  resolution_code: string | null;
  resolution_code_id?: string | null;
  pending_reason?: string | null;
  resolution_notes: string | null;
  resolved_at: string | null;
  closed_at: string | null;
  sla_due_at: string | null;
  sla_breached: boolean;
  response_due_at?: string | null;
  response_breached?: boolean;
  responded_at?: string | null;
  sla_definition_id?: string | null;
  sla_paused_at?: string | null;
  sla_paused_ms?: number;
  ola_group_id?: string | null;
  ola_response_due_at?: string | null;
  ola_resolution_due_at?: string | null;
  ola_responded_at?: string | null;
  ola_paused_at?: string | null;
  ola_response_mark?: 'met' | 'breached' | 'paused' | null;
  ola_resolution_mark?: 'met' | 'breached' | 'paused' | null;
  created_at: string;
  updated_at: string;
  assigned_to_name?: string;
  assignment_group_name?: string;
  caller_name?: string;
  caller_email?: string;
  caller_phone?: string;
  caller_mobile?: string;
  caller_vip?: boolean;
  caller_department_name?: string;
  caller_manager_name?: string | null;
  service_name?: string;
  ci_name?: string;
  ci_display_name?: string;
  linked_major_incidents?: Array<{
    id: string;
    number?: string;
    title: string;
    status: string;
    link_kind: 'primary' | 'related';
  }>;
  custom_fields?: Record<string, unknown>;
  opened_via?: string | null;
  company_id?: string | null;
  company_name?: string | null;
  location_id?: string | null;
  parent_incident_id?: string | null;
  parent_incident_number?: string | null;
  duplicate_of_id?: string | null;
  duplicate_of_number?: string | null;
  restricted?: boolean;
  reopen_count?: number;
  last_reopened_at?: string | null;
  knowledge_article_id?: string | null;
}

export interface IncidentCategory {
  id: string;
  name: string;
  description?: string | null;
  parent_id: string | null;
  parent_name?: string | null;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface IncidentResolutionCode {
  id: string;
  code: string;
  label: string;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface IncidentProblemLink {
  problem_id: string;
  incident_id: string;
  relationship_type: 'caused_by' | 'related_to' | 'symptom_of';
  created_at: string;
  problem_number?: string;
  problem_title?: string;
  problem_status?: string;
  problem_priority?: 'low' | 'medium' | 'high' | 'critical';
}

export interface KnownErrorSuggestion {
  id: string;
  title: string;
  symptoms: string;
  workaround: string;
  severity: string | null;
  problem_id: string;
  problem_number: string;
}

export interface SimilarIncident {
  id: string;
  number: string;
  title: string;
  status: string;
  priority: number;
  category: string | null;
  subcategory: string | null;
  service_id: string | null;
  service_name?: string | null;
  configuration_item_id: string | null;
  ci_name?: string | null;
  ci_display_name?: string | null;
  similarity_score: number;
  created_at: string;
  updated_at: string;
}

export interface IncidentStats {
  open_total: number;
  sla_breached: number;
  assigned_to_me: number;
  unassigned?: number;
  opened_today?: number;
  stale_7d?: number;
  older_than_30d?: number;
  by_priority: Array<{ priority: number; label: string; count: number }>;
}

export interface IncidentAiSuggestion {
  id: string;
  incident_id: string;
  tenant_id: string;
  suggested_category: string | null;
  suggested_category_id?: string | null;
  suggested_impact: string | null;
  suggested_urgency: string | null;
  suggested_tags: string[];
  sentiment: string | null;
  confidence: number | null;
  raw_json: Record<string, unknown>;
  status: 'pending' | 'accepted' | 'rejected';
  created_at: string;
}

export interface JournalEntry {
  id: string;
  incident_id: string;
  author_id: string;
  entry_type: string;
  content: string;
  is_customer_visible: boolean;
  created_at: string;
  author_name?: string;
}

export interface IncidentEmail {
  id: string;
  direction: string;
  from_address: string;
  to_addresses: string;
  subject: string;
  body_text: string | null;
  created_at: string;
}
