/* SPDX-License-Identifier: AGPL-3.0-only */
import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router';
import { useTranslations } from 'use-intl';
import { useAuth } from '../../context/AuthContext';
import { search as searchApi, type SearchResult } from '../../api/client';
import { TYPE_ICON, normalizeResultType } from '../../components/globalSearchConfig';
import { AppIcon } from '../../components/globalSearchIcons';
import { useAiAssistant } from '../../components/ai/aiAssistantContext';

function useGreeting(name: string): string {
  const t = useTranslations('pages.ess.home');
  const hour = new Date().getHours();
  if (hour < 12) return t('goodMorning', { name });
  if (hour < 17) return t('goodAfternoon', { name });
  return t('goodEvening', { name });
}

function ESSSearchBar() {
  const t = useTranslations('pages.ess.home');
  const navigate = useNavigate();
  const assistant = useAiAssistant();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [focused, setFocused] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setFocused(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const active = list.querySelector<HTMLElement>('[data-active="true"]');
    active?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, results]);

  const typeLabel = useCallback(
    (type: string) => {
      const key = normalizeResultType(type) as
        | 'incident'
        | 'change'
        | 'problem'
        | 'knowledge'
        | 'ci'
        | 'catalog';
      if (key in TYPE_ICON) return t(`searchTypes.${key}`);
      return type;
    },
    [t],
  );

  const doSearch = useCallback(async (q: string) => {
    if (q.length < 2) {
      setResults([]);
      setSearchError('');
      return;
    }
    setLoading(true);
    setSearchError('');
    try {
      const { results: r } = await searchApi.query(q, 8);
      setResults(r);
      setActiveIndex(0);
    } catch (err: unknown) {
      setResults([]);
      setSearchError(err instanceof Error ? err.message : t('searchFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  const handleChange = (q: string) => {
    setQuery(q);
    setSearchError('');
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => doSearch(q), 250);
  };

  const showAsk = Boolean(assistant?.assistantAvailable && query.trim().length >= 2);
  const optionCount = results.length + (showAsk ? 1 : 0);

  const handleSelect = (r: SearchResult) => {
    navigate(r.path);
    setQuery('');
    setResults([]);
    setFocused(false);
  };

  const askAssistant = () => {
    const text = query.trim();
    if (!text) return;
    assistant?.openWithDraft(text);
    setQuery('');
    setResults([]);
    setFocused(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!showDropdown) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (optionCount <= 0) return;
      setActiveIndex((i) => Math.min(i + 1, optionCount - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (optionCount <= 0) return;
      setActiveIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (showAsk && activeIndex === results.length) {
        askAssistant();
        return;
      }
      const r = results[activeIndex];
      if (r) handleSelect(r);
    } else if (e.key === 'Escape') {
      setFocused(false);
    }
  };

  const showDropdown = focused && query.length >= 2 && (loading || results.length > 0 || !!searchError || showAsk);

  return (
    <div ref={wrapperRef} className="relative w-full max-w-2xl mx-auto">
      <div className="relative">
        <div className="absolute inset-y-0 left-4 flex items-center pointer-events-none">
          {loading ? (
            <svg className="w-5 h-5 text-gray-400 animate-spin" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
            </svg>
          ) : (
            <svg className="w-5 h-5 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
          )}
        </div>
        <input
          ref={inputRef}
          autoFocus
          value={query}
          onChange={(e) => handleChange(e.target.value)}
          onFocus={() => setFocused(true)}
          onKeyDown={handleKeyDown}
          placeholder={t('searchPlaceholder')}
          className="w-full pl-12 pr-4 py-4 text-base rounded-2xl border border-gray-200 shadow-md focus:outline-hidden focus:ring-2 focus:border-transparent bg-white placeholder-gray-400 text-gray-900"
          style={{ '--tw-ring-color': 'var(--color-primary)' } as React.CSSProperties}
        />
      </div>

      {showDropdown && (
        <div
          ref={listRef}
          className="absolute top-full mt-2 w-full max-h-80 overflow-y-auto bg-white rounded-xl shadow-xl border border-gray-100 z-50"
        >
          {searchError ? (
            <p className="px-4 py-6 text-sm text-red-600 text-center">{searchError}</p>
          ) : loading && results.length === 0 ? (
            <p className="px-4 py-6 text-sm text-gray-400 text-center">{t('searching')}</p>
          ) : results.length === 0 ? (
            <p className="px-4 py-6 text-sm text-gray-400 text-center">
              {t('noResultsFor', { query })}
            </p>
          ) : (
            results.map((r, i) => {
              const resultType = normalizeResultType(r.type);
              return (
                <button
                  key={`${r.type}-${r.id}`}
                  type="button"
                  data-active={activeIndex === i ? 'true' : undefined}
                  onClick={() => handleSelect(r)}
                  className={`w-full flex items-center gap-3 px-4 py-3 text-left transition-colors ${
                    activeIndex === i ? 'bg-primary/10' : 'hover:bg-gray-50'
                  } ${i < results.length - 1 ? 'border-b border-gray-50' : ''}`}
                >
                  <span className="w-7 h-7 rounded-md bg-gray-100 flex items-center justify-center text-sm shrink-0 text-gray-600">
                    <AppIcon name={TYPE_ICON[resultType] ?? 'record'} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 mb-0.5">
                      <span className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider">
                        {typeLabel(resultType)}
                      </span>
                      <span className="text-[10px] text-gray-400 font-mono">{r.identifier}</span>
                    </div>
                    <p className={`text-sm font-medium truncate ${activeIndex === i ? 'text-primary' : 'text-gray-800'}`}>
                      {r.title}
                    </p>
                    {r.subtitle && (
                      <p className="text-xs text-gray-400 truncate mt-0.5">{r.subtitle}</p>
                    )}
                  </div>
                </button>
              );
            })
          )}
          {showAsk && (
            <button
              type="button"
              data-active={activeIndex === results.length ? 'true' : undefined}
              onClick={askAssistant}
              className={`w-full flex items-center gap-3 px-4 py-3 text-left border-t border-gray-100 transition-colors ${
                activeIndex === results.length ? 'bg-primary/10' : 'hover:bg-gray-50'
              }`}
            >
              <span className="w-7 h-7 rounded-md bg-primary/10 text-primary flex items-center justify-center text-sm shrink-0">
                <AppIcon name="help" />
              </span>
              <div className="min-w-0">
                <p className={`text-sm font-medium truncate ${activeIndex === results.length ? 'text-primary' : 'text-gray-800'}`}>
                  {t('askAssistant')}
                </p>
                <p className="text-xs text-gray-400 truncate">{query.trim()}</p>
              </div>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

interface QuickCard {
  labelKey: 'incident' | 'catalog' | 'requests' | 'knowledge';
  path: string;
  icon: React.ReactNode;
  color: string;
}

const quickCardDefs: QuickCard[] = [
  {
    labelKey: 'incident',
    path: '/incidents/new',
    color: 'bg-rose-500',
    icon: (
      <svg className="w-6 h-6 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m0 3.75h.008M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
      </svg>
    ),
  },
  {
    labelKey: 'catalog',
    path: '/catalog',
    color: 'bg-violet-500',
    icon: (
      <svg className="w-6 h-6 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
      </svg>
    ),
  },
  {
    labelKey: 'knowledge',
    path: '/knowledge',
    color: 'bg-emerald-500',
    icon: (
      <svg className="w-6 h-6 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
      </svg>
    ),
  },
  {
    labelKey: 'requests',
    path: '/requests',
    color: 'bg-sky-500',
    icon: (
      <svg className="w-6 h-6 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
      </svg>
    ),
  },
];

export default function ESSHomePage() {
  const t = useTranslations('pages.ess.home');
  const tActions = useTranslations('common.actions');
  const { user } = useAuth();
  const navigate = useNavigate();

  const displayName = user?.display_name?.split(' ')[0] ?? t('defaultName');
  const greeting = useGreeting(displayName);

  return (
    <div className="flex flex-col">
      <section className="relative bg-linear-to-br from-slate-900 to-indigo-950 text-white">
        {/* Clip the decorative grid only — not the search dropdown */}
        <div className="absolute inset-0 overflow-hidden pointer-events-none" aria-hidden>
          <div
            className="absolute inset-0 opacity-[0.04]"
            style={{
              backgroundImage: 'linear-gradient(var(--color-primary) 1px, transparent 1px), linear-gradient(to right, var(--color-primary) 1px, transparent 1px)',
              backgroundSize: '40px 40px',
            }}
          />
        </div>
        <div className="relative max-w-6xl mx-auto px-4 sm:px-6 pt-12 pb-10 sm:pt-16 sm:pb-12 flex flex-col items-center text-center">
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight mb-2">
            {greeting}
          </h1>
          <p className="text-slate-400 text-base mb-8">
            {t('helpToday')}
          </p>
          <ESSSearchBar />
        </div>
      </section>

      <section className="max-w-6xl mx-auto w-full px-4 sm:px-6 py-10">
        <h2 className="text-sm font-semibold text-gray-500 uppercase tracking-wider mb-4">
          {t('quickAccess')}
        </h2>
        <div className="grid grid-cols-4 gap-3 sm:gap-4">
          {quickCardDefs.map((card) => (
            <button
              key={card.path}
              onClick={() => navigate(card.path)}
              className="group text-left bg-white rounded-xl border border-gray-200 p-3 sm:p-5 hover:shadow-md hover:border-gray-300 transition-all duration-150"
            >
              <div className={`w-9 h-9 sm:w-11 sm:h-11 ${card.color} rounded-xl flex items-center justify-center mb-2 sm:mb-4 group-hover:scale-105 transition-transform`}>
                {card.icon}
              </div>
              <p className="text-sm sm:text-base font-semibold text-gray-900 mb-1 leading-snug">{t(`cards.${card.labelKey}.label`)}</p>
              <p className="hidden sm:block text-sm text-gray-500 leading-snug">{t(`cards.${card.labelKey}.description`)}</p>
              <div className="mt-3 sm:mt-4 flex items-center gap-1 text-xs sm:text-sm font-medium" style={{ color: 'var(--color-primary)' }}>
                {tActions('open')}
                <svg className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                </svg>
              </div>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
