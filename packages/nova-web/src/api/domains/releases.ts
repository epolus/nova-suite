/* SPDX-License-Identifier: AGPL-3.0-only */
import type { CreateReleaseInput, UpdateReleaseInput } from '@nova-suite/shared/schemas';
import { request } from '../http';
import type { Release } from '../types';

export const releases = {
  list: (params: Record<string, string> = {}, page?: number, limit?: number) => {
    const qs = new URLSearchParams(params);
    if (page) qs.set('page', String(page));
    if (limit) qs.set('limit', String(limit));
    const suffix = qs.size ? `?${qs}` : '';
    return request<{ releases: Release[]; pagination?: { page: number; limit: number; total: number; pages: number } }>(`/releases${suffix}`);
  },
  get: (id: string) => request<Release>(`/releases/${id}`),
  create: (data: CreateReleaseInput) =>
    request<Release>('/releases', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: UpdateReleaseInput) =>
    request<Release>(`/releases/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  linkChange: (id: string, change_id: string) =>
    request<Release>(`/releases/${id}/changes`, { method: 'POST', body: JSON.stringify({ change_id }) }),
  unlinkChange: (id: string, changeId: string) =>
    request<Release>(`/releases/${id}/changes/${changeId}`, { method: 'DELETE' }),
  linkCi: (id: string, ci_id: string) =>
    request<Release>(`/releases/${id}/cis`, { method: 'POST', body: JSON.stringify({ ci_id }) }),
  unlinkCi: (id: string, ciId: string) =>
    request<Release>(`/releases/${id}/cis/${ciId}`, { method: 'DELETE' }),
  addEnvironment: (id: string, data: { name: string; status?: string; deployed_at?: string | null; notes?: string | null; sort_order?: number }) =>
    request<Release>(`/releases/${id}/environments`, { method: 'POST', body: JSON.stringify(data) }),
  updateEnvironment: (id: string, envId: string, data: { name?: string; status?: string; deployed_at?: string | null; notes?: string | null; sort_order?: number }) =>
    request<Release>(`/releases/${id}/environments/${envId}`, { method: 'PATCH', body: JSON.stringify(data) }),
  removeEnvironment: (id: string, envId: string) =>
    request<Release>(`/releases/${id}/environments/${envId}`, { method: 'DELETE' }),
};
