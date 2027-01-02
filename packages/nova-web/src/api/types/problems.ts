/* SPDX-License-Identifier: AGPL-3.0-only */
export type ProblemStatus =
  | 'new'
  | 'investigating'
  | 'root_cause_identified'
  | 'fix_in_progress'
  | 'resolved'
  | 'closed'
  | 'known_error'
  | 'cancelled';

export type ProblemResolutionCode = 'fix_applied' | 'risk_accepted' | 'duplicate' | 'canceled';

export type ProblemLifecycleAction =
  | 'confirm'
  | 'identify_root_cause'
  | 'mark_known_error'
  | 'start_fix'
  | 'resolve'
  | 'complete'
  | 'cancel'
  | 'accept_risk'
  | 'duplicate'
  | 'reanalyze'
  | 'resolve_related_incidents';

export interface Problem {
  id: string;
  number: string;
  title: string;
  description: string | null;
  priority: 'low' | 'medium' | 'high' | 'critical';
  impact: 'low' | 'medium' | 'high';
  urgency: 'low' | 'medium' | 'high';
  category: string | null;
  status: ProblemStatus;
  root_cause: string | null;
  symptoms: string | null;
  workaround: string | null;
  permanent_fix: string | null;
  reported_by: string;
  assigned_to: string | null;
  assignment_group_id: string | null;
  affected_ci: string | null;
  resolution_notes: string | null;
  resolution_code?: ProblemResolutionCode | null;
  duplicate_of_id?: string | null;
  duplicate_of_number?: string | null;
  risk_accepted_reason?: string | null;
  confirmed_at?: string | null;
  resolved_at: string | null;
  resolved_by: string | null;
  closed_at: string | null;
  closed_by: string | null;
  sla_due_at?: string | null;
  sla_breached?: boolean;
  created_at: string;
  updated_at: string;
  reported_by_name?: string;
  assigned_to_name?: string;
  assignment_group_name?: string;
  affected_ci_name?: string;
  incident_count?: number;
  open_incident_count?: number;
  custom_fields?: Record<string, unknown>;
}

export interface ProblemIncidentLink {
  problem_id: string;
  incident_id: string;
  relationship_type: 'caused_by' | 'related_to' | 'symptom_of';
  created_at: string;
  incident_number?: string;
  incident_title?: string;
  incident_status?: string;
}

export interface ProblemTask {
  id: string;
  problem_id: string;
  title: string;
  description: string | null;
  task_type: 'investigate' | 'analyze' | 'test' | 'document' | 'rca' | 'general' | null;
  status: 'pending' | 'in_progress' | 'completed' | 'blocked';
  assigned_to: string | null;
  assigned_to_name?: string;
  assignment_group_id?: string | null;
  assignment_group_name?: string;
  cause_notes?: string | null;
  workaround?: string | null;
  proposed_fix?: string | null;
  due_date: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface KnownError {
  id: string;
  problem_id: string;
  title: string;
  symptoms: string;
  workaround: string;
  root_cause?: string | null;
  permanent_fix_eta: string | null;
  tags: string[];
  severity: 'low' | 'medium' | 'high' | 'critical' | null;
  is_active: boolean;
  kb_article_id: string | null;
  kb_article_number?: string | null;
  kb_article_title?: string | null;
  problem_number?: string;
  problem_title?: string;
  affected_ci?: string | null;
  affected_ci_name?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProblemJournalEntry {
  id: string;
  problem_id: string;
  author_id: string;
  entry_type: string;
  content: string;
  is_customer_visible: boolean;
  created_at: string;
  author_name?: string;
}

export interface ProblemChangeLink {
  id: string;
  number: string;
  title: string;
  status: string;
  related_problem_id: string | null;
  updated_at: string;
}

export interface RecurrenceCandidateIncident {
  id: string;
  number: string;
  title: string;
  status: string;
  priority: number;
  title_similarity: number;
}

export interface RecurrenceCandidate {
  seed_id: string;
  representative_title: string;
  configuration_item_id: string | null;
  service_id: string | null;
  configuration_item_name?: string | null;
  service_name?: string | null;
  incident_ids: string[];
  incidents: RecurrenceCandidateIncident[];
  incident_count: number;
  avg_similarity: number;
}
