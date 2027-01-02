/* SPDX-License-Identifier: AGPL-3.0-only */
import { request } from '../http';
import type {
  EntitlementAssignment,
  SoftwareEntitlement,
  SoftwareProduct,
  Supplier,
  SupplierContract,
} from '../types/itam';

type PageMeta = { page: number; limit: number; total: number; pages: number };

function querySuffix(params: Record<string, string> = {}): string {
  const qs = new URLSearchParams(params);
  return qs.size ? `?${qs}` : '';
}

export const itam = {
  suppliers: (params: Record<string, string> = {}) =>
    request<{ suppliers: Supplier[]; pagination?: PageMeta }>(`/itam/suppliers${querySuffix(params)}`),
  supplier: (id: string) =>
    request<Supplier & { contracts: Array<Pick<SupplierContract, 'id' | 'number' | 'name' | 'status' | 'end_date'>> }>(`/itam/suppliers/${id}`),
  createSupplier: (data: { name: string; contact_email?: string | null; phone?: string | null; website?: string | null; notes?: string | null; is_active?: boolean }) =>
    request<Supplier>('/itam/suppliers', { method: 'POST', body: JSON.stringify(data) }),
  updateSupplier: (id: string, data: Record<string, unknown>) =>
    request<Supplier>(`/itam/suppliers/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  contracts: (params: Record<string, string> = {}) =>
    request<{ contracts: SupplierContract[]; pagination?: PageMeta }>(`/itam/contracts${querySuffix(params)}`),
  contract: (id: string) =>
    request<SupplierContract & { assets: Array<{ id: string; asset_tag: string; name: string; status: string }> }>(`/itam/contracts/${id}`),
  createContract: (data: Record<string, unknown>) =>
    request<SupplierContract>('/itam/contracts', { method: 'POST', body: JSON.stringify(data) }),
  updateContract: (id: string, data: Record<string, unknown>) =>
    request<SupplierContract>(`/itam/contracts/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  products: () => request<{ products: SoftwareProduct[] }>('/itam/products'),
  entitlements: (params: Record<string, string> = {}) =>
    request<{ entitlements: SoftwareEntitlement[]; pagination?: PageMeta }>(`/itam/entitlements${querySuffix(params)}`),
  createEntitlement: (data: Record<string, unknown>) =>
    request<SoftwareEntitlement>('/itam/entitlements', { method: 'POST', body: JSON.stringify(data) }),
  entitlement: (id: string) =>
    request<SoftwareEntitlement & { assignments: EntitlementAssignment[] }>(`/itam/entitlements/${id}`),
  updateEntitlement: (id: string, data: Record<string, unknown>) =>
    request<SoftwareEntitlement>(`/itam/entitlements/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  assignSeat: (id: string, data: { user_id?: string; asset_id?: string; notes?: string | null }) =>
    request<EntitlementAssignment>(`/itam/entitlements/${id}/assign`, { method: 'POST', body: JSON.stringify(data) }),
  unassignSeat: (id: string, assignmentId: string) =>
    request<{ success: boolean }>(`/itam/entitlements/${id}/unassign`, {
      method: 'POST',
      body: JSON.stringify({ assignment_id: assignmentId }),
    }),
};
