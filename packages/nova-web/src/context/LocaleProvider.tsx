/* SPDX-License-Identifier: AGPL-3.0-only */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { IntlProvider } from 'use-intl';
import { auth } from '../api/client';
import { getSessionUserId } from '../api/http';
import type { AppLocale } from '../i18n/config';
import {
  DEFAULT_LOCALE,
  LOCALE_PREFERENCE_SCOPE,
  LOCALE_STORAGE_KEY,
  SUPPORTED_LOCALES,
  isSupportedLocale,
  resolveBrowserLocale,
} from '../i18n/config';
import enMessages from '../i18n/messages/en.json';
import { resolveLocaleMessages, type MessageDict } from '../i18n/mergeMessages';
import { LocaleContext, type LocaleContextValue } from './LocaleContext';

const EN_MESSAGES = enMessages as MessageDict;
const localeLoaders: Record<Exclude<AppLocale, 'en'>, () => Promise<{ default: MessageDict }>> = {
  de: () => import('../i18n/messages/de.json') as Promise<{ default: MessageDict }>,
  'de-ch': () => import('../i18n/messages/de-ch.json') as Promise<{ default: MessageDict }>,
  fr: () => import('../i18n/messages/fr.json') as Promise<{ default: MessageDict }>,
  it: () => import('../i18n/messages/it.json') as Promise<{ default: MessageDict }>,
};

const loadedLocales = new Map<AppLocale, MessageDict>([['en', EN_MESSAGES]]);
const mergedCache = new Map<string, MessageDict>();

function cachedLocaleMessages(locale: AppLocale, catalogs: Record<string, MessageDict>): MessageDict {
  const signature = `${locale}:${Object.keys(catalogs).sort().join(',')}`;
  const cached = mergedCache.get(signature);
  if (cached) return cached;
  const resolved = resolveLocaleMessages(locale, catalogs);
  mergedCache.set(signature, resolved);
  return resolved;
}

function readStoredLocale(): AppLocale {
  try {
    const raw = localStorage.getItem(LOCALE_STORAGE_KEY);
    if (isSupportedLocale(raw)) return raw;
  } catch {
    // ignore
  }
  return resolveBrowserLocale(typeof navigator !== 'undefined' ? navigator.language : DEFAULT_LOCALE);
}

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<AppLocale>(() => readStoredLocale());
  const [catalogs, setCatalogs] = useState<Record<string, MessageDict>>(() => Object.fromEntries(loadedLocales));

  const setLocale = useCallback((next: AppLocale) => {
    setLocaleState((prev) => {
      if (prev === next) return prev;
      try {
        if (getSessionUserId()) {
          void auth.setPreference(LOCALE_PREFERENCE_SCOPE, { value: next }).catch(() => {});
        }
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const applyRemoteLocale = useCallback((next: AppLocale) => {
    setLocaleState(next);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    } catch {
      // ignore
    }
    document.documentElement.lang = locale;
  }, [locale]);

  useEffect(() => {
    if (locale === 'en' || loadedLocales.has(locale)) return;
    let cancelled = false;
    void localeLoaders[locale]().then((mod) => {
      if (cancelled) return;
      loadedLocales.set(locale, mod.default);
      setCatalogs(Object.fromEntries(loadedLocales));
    }).catch(() => {
      // English remains the fallback catalog.
    });
    return () => {
      cancelled = true;
    };
  }, [locale]);

  const messages = useMemo(
    () => cachedLocaleMessages(locale, catalogs),
    [locale, catalogs],
  );

  const value = useMemo<LocaleContextValue>(
    () => ({
      locale,
      supportedLocales: SUPPORTED_LOCALES,
      setLocale,
      applyRemoteLocale,
      getStoredLocale: readStoredLocale,
    }),
    [locale, setLocale, applyRemoteLocale],
  );

  return (
    <LocaleContext.Provider value={value}>
      <IntlProvider locale={locale} messages={messages}>
        {children}
      </IntlProvider>
    </LocaleContext.Provider>
  );
}
