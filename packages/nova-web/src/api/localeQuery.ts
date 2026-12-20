/* SPDX-License-Identifier: AGPL-3.0-only */
import { DEFAULT_LOCALE, LOCALE_STORAGE_KEY, isSupportedLocale } from '../i18n/config';

export function currentUiLocale(): string {
  try {
    const stored = localStorage.getItem(LOCALE_STORAGE_KEY);
    if (isSupportedLocale(stored)) return stored;
  } catch {
    // storage unavailable
  }
  return DEFAULT_LOCALE;
}

export function withUiLocale(path: string): string {
  const locale = currentUiLocale();
  return `${path}${path.includes('?') ? '&' : '?'}locale=${encodeURIComponent(locale)}`;
}
