/* SPDX-License-Identifier: AGPL-3.0-only */
import type { LoginInput } from '@nova-suite/shared/schemas';
import { request } from '../http';
import type { User, UserListItem } from '../types';

export type LoginResult =
  | { user: User; token?: string; recovery_codes?: string[] }
  | { mfa_required: true; mfa_token: string }
  | { mfa_setup_required: true; mfa_token: string };

export type LdapAdminConfig = {
  enabled: boolean;
  url: string;
  startTls: boolean;
  bindDn: string;
  bindPasswordSet: boolean;
  baseDn: string;
  userFilter: string;
  emailAttribute: string;
  firstNameAttribute: string;
  lastNameAttribute: string;
  displayNameAttribute: string;
  autoProvision: boolean;
  defaultRole: string;
  tlsRejectUnauthorized: boolean;
};

export const auth = {
  login: (email: string, password: string) => {
    const body: LoginInput = { email, password };
    return request<LoginResult>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },
  verifyMfa: (mfa_token: string, code: string) =>
    request<{ user: User; recovery_codes?: string[] }>('/auth/mfa/verify', {
      method: 'POST',
      body: JSON.stringify({ mfa_token, code }),
    }),
  setupMfaLogin: (mfa_token: string) =>
    request<{ secret: string; otpauthUrl: string }>('/auth/mfa/setup-login', {
      method: 'POST',
      body: JSON.stringify({ mfa_token }),
    }),
  confirmMfaLogin: (mfa_token: string, code: string) =>
    request<{ user: User; recovery_codes?: string[] }>('/auth/mfa/confirm-login', {
      method: 'POST',
      body: JSON.stringify({ mfa_token, code }),
    }),
  mfaStatus: () => request<{ enabled: boolean; required: boolean; recovery_codes_remaining: number }>('/auth/mfa'),
  setupMfa: () => request<{ secret: string; otpauthUrl: string }>('/auth/mfa/setup', { method: 'POST', body: JSON.stringify({}) }),
  enableMfa: (code: string) =>
    request<{ enabled: boolean; recovery_codes: string[] }>('/auth/mfa/enable', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),
  disableMfa: (code: string, password?: string) =>
    request<{ enabled: boolean }>('/auth/mfa/disable', {
      method: 'POST',
      body: JSON.stringify({ code, password }),
    }),
  ldapSettings: () => request<{ ldap: LdapAdminConfig; mfa_required: boolean }>('/admin/ldap'),
  saveLdapSettings: (payload: Record<string, unknown>) =>
    request<{ ldap: LdapAdminConfig; mfa_required: boolean }>('/admin/ldap', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  testLdap: (payload: Record<string, unknown>) =>
    request<{ ok: boolean; sampleCount: number }>('/admin/ldap/test', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  syncLdap: () => request<{ found: number; upserted: number }>('/admin/ldap/sync', { method: 'POST', body: JSON.stringify({}) }),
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
      ldap_enabled?: boolean;
      demo_login_enabled?: boolean;
    }>('/auth/sso/config'),
  exchangeSsoCode: (code: string) =>
    request<{ user: User }>('/auth/sso/exchange', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),
};
