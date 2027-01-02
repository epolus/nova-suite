/* SPDX-License-Identifier: AGPL-3.0-only */
export interface Supplier {
  id: string;
  name: string;
  contact_email: string | null;
  phone: string | null;
  website: string | null;
  notes: string | null;
  is_active: boolean;
}

export interface SupplierContract {
  id: string;
  supplier_id: string;
  supplier_name?: string;
  number: string;
  name: string;
  contract_type: string;
  status: string;
  start_date: string | null;
  end_date: string | null;
  cost: number | null;
  currency: string;
  notes: string | null;
}

export interface SoftwareProduct {
  id: string;
  name: string;
  publisher: string | null;
  version: string;
  category: string | null;
}

export interface SoftwareEntitlement {
  id: string;
  product_id: string;
  product_name?: string;
  product_publisher?: string | null;
  product_version?: string;
  contract_id: string | null;
  contract_number?: string | null;
  license_type: string;
  seats_purchased: number;
  seats_used?: number;
  expires_at: string | null;
  notes: string | null;
}

export interface EntitlementAssignment {
  id: string;
  entitlement_id: string;
  user_id: string | null;
  asset_id: string | null;
  user_name?: string | null;
  asset_tag?: string | null;
  asset_name?: string | null;
  assigned_at: string;
  notes: string | null;
}
