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
};
