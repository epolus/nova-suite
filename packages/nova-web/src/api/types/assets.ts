/* SPDX-License-Identifier: AGPL-3.0-only */
export interface Asset {
  id: string;
  asset_tag: string;
  name: string;
  category: string;
  status: string;
  owner_user_id: string | null;
  linked_ci_id: string | null;
  vendor_name: string | null;
  purchase_cost: number | null;
  purchase_currency: string;
  purchase_date: string | null;
  warranty_expires_at: string | null;
  contract_ref: string | null;
  contract_id: string | null;
  depreciation_months: number | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  owner_name?: string;
  linked_ci_name?: string;
  custom_fields?: Record<string, unknown>;
}

export interface AssetAssignment {
  id: string;
  asset_id: string;
  user_id: string;
  assigned_by: string;
  assigned_at: string;
  returned_at: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  user_name?: string;
  assigned_by_name?: string;
}

export interface Release {
  id: string;
  number: string;
  title: string;
  description: string | null;
  status: string;
  release_type: string;
  risk_level: string;
  planned_start: string | null;
  planned_end: string | null;
  deployed_at: string | null;
  owner_user_id: string | null;
  change_id: string | null;
  validation_notes: string | null;
  rollback_plan: string | null;
  created_at: string;
  updated_at: string;
  owner_name?: string;
  change_number?: string;
  change_title?: string;
  custom_fields?: Record<string, unknown>;
  changes?: ReleaseChangeLink[];
  cis?: ReleaseCiLink[];
  environments?: ReleaseEnvironment[];
}

export interface ReleaseChangeLink {
  change_id: string;
  number: string;
  title: string;
  status: string;
}

export interface ReleaseCiLink {
  ci_id: string;
  name: string;
  display_name: string | null;
  status: string;
}

export interface ReleaseEnvironment {
  id: string;
  name: string;
  status: string;
  deployed_at: string | null;
  notes: string | null;
  sort_order: number;
}
