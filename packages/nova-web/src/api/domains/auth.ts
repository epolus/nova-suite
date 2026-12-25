/* SPDX-License-Identifier: AGPL-3.0-only */
import type { LoginInput } from '@nova-suite/shared/schemas';
import { request } from '../http';
import type { User, UserListItem } from '../types';

export const auth = {
  login: (email: string, password: string) => {
    const body: LoginInput = { email, password };
    return request<{ user: User }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },
  logout: () => request<void>('/auth/logout', { method: 'POST' }),
  me: () => request<{ user: User | null }>('/auth/me'),
  updateTimeFormat: (time_format: '12h' | '24h') =>
    request<{ user: User }>('/auth/me/time-format', {
      method: 'PATCH',
      body: JSON.stringify({ time_format }),
    }),
  updateDateFormat: (date_format: 'DD.MM.YYYY' | 'MM/DD/YYYY' | 'YYYY-MM-DD') =>
    request<{ user: User }>('/auth/me/date-format', {
      method: 'PATCH',
      body: JSON.stringify({ date_format }),
    }),
  getPreference: (scope: string) =>
    request<{ preference: Record<string, unknown> | null }>(`/auth/me/preferences/${encodeURIComponent(scope)}`),
  setPreference: (scope: string, value: Record<string, unknown>) =>
    request<{ success: boolean }>(`/auth/me/preferences/${encodeURIComponent(scope)}`, {
      method: 'PUT',
      body: JSON.stringify({ value }),
    }),
  users: (params: { q?: string; ids?: string[]; limit?: number } = {}) => {
    const qs = new URLSearchParams();
    if (params.q) qs.set('q', params.q);
    if (params.ids?.length) qs.set('ids', params.ids.join(','));
    qs.set('limit', String(params.limit ?? (params.ids?.length || 20)));
    return request<{ users: UserListItem[] }>(`/auth/users?${qs}`);
  },
  ssoConfig: () =>
    request<{
      enabled: boolean;
      provider_name: string;
      local_login_enabled?: boolean;
      demo_login_enabled?: boolean;
    }>('/auth/sso/config'),
  exchangeSsoCode: (code: string) =>
    request<{ user: User }>('/auth/sso/exchange', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),
};
