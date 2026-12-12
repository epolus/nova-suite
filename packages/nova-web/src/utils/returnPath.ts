/* SPDX-License-Identifier: AGPL-3.0-only */

const RETURN_KEY = 'nova_return_to';

/** Same-origin in-app path only. Rejects protocol-relative and login loops. */
export function safeReturnPath(raw: string | null | undefined): string {
  if (!raw) return '/';
  let value: string;
  try {
    value = decodeURIComponent(raw);
  } catch {
    return '/';
  }
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/login')) return '/';
  if (value.includes('\\') || value.includes('://')) return '/';
  return value;
}

export function loginPathForCurrentLocation(): string {
  const path = `${window.location.pathname}${window.location.search}`;
  if (!path || path.startsWith('/login')) return '/login';
  return `/login?next=${encodeURIComponent(path)}`;
}

export function rememberReturnPath(path: string): void {
  try {
    sessionStorage.setItem(RETURN_KEY, safeReturnPath(path));
  } catch {
    // storage unavailable
  }
}

export function takeRememberedReturnPath(): string | null {
  try {
    const value = sessionStorage.getItem(RETURN_KEY);
    sessionStorage.removeItem(RETURN_KEY);
    return value;
  } catch {
    return null;
  }
}
