/* SPDX-License-Identifier: AGPL-3.0-only */
import { useMemo } from 'react';
import { useTranslations } from 'use-intl';
import type { Change, ChangeBlackout } from '@/api/client';
import Badge from '../../components/Badge';
import { formatDate, formatDateTime } from '../../utils/dateTime';
import {
  DAY_KEYS,
  RISK_BG,
  RISK_COLOR,
  RISK_TEXT,
  blackoutsOnDay,
  buildGrid,
  dayInScheduleRange,
  indexBlackoutDays,
  indexChangesByDay,
  toDateKey,
} from './changeCalendarUtils';

export function ChangeCalendarBoard({
  items,
  blackouts,
  viewYear,
  viewMonth,
  selectedKey,
  onSelectDay,
  onPrevMonth,
  onNextMonth,
  onToday,
  highlightStart,
  highlightEnd,
  currentChangeId,
  onOpenChange,
  compact = false,
}: {
  items: Change[];
  blackouts: ChangeBlackout[];
  viewYear: number;
  viewMonth: number;
  selectedKey: string | null;
  onSelectDay: (key: string) => void;
  onPrevMonth: () => void;
  onNextMonth: () => void;
  onToday: () => void;
  highlightStart?: string;
  highlightEnd?: string;
  currentChangeId?: string | null;
  onOpenChange?: (id: string) => void;
  compact?: boolean;
}) {
  const tChanges = useTranslations('pages.changes');
  const todayKey = toDateKey(new Date());
  const changesByDay = useMemo(() => indexChangesByDay(items), [items]);
  const blackoutDays = useMemo(() => indexBlackoutDays(blackouts), [blackouts]);
  const grid = useMemo(() => buildGrid(viewYear, viewMonth), [viewYear, viewMonth]);
  const selectedChanges = selectedKey ? (changesByDay.get(selectedKey) ?? []) : [];
  const selectedBlackouts = selectedKey ? blackoutsOnDay(blackouts, selectedKey) : [];

  return (
    <div className="flex gap-5 items-start flex-col xl:flex-row">
      <div className="flex-1 min-w-0 w-full">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onPrevMonth}
              className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500 hover:text-gray-900 transition-colors"
              aria-label={tChanges('previousMonth')}
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <h2 className="text-base font-semibold text-gray-900 w-44 text-center">
              {tChanges(`months.${viewMonth}` as 'months.0')} {viewYear}
            </h2>
            <button
              type="button"
              onClick={onNextMonth}
              className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500 hover:text-gray-900 transition-colors"
              aria-label={tChanges('nextMonth')}
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
              </svg>
            </button>
          </div>
          <button
            type="button"
            onClick={onToday}
            className="px-3 py-1.5 text-xs font-medium border border-gray-200 rounded-lg hover:bg-gray-50 text-gray-600 transition-colors"
          >
            {tChanges('today')}
          </button>
        </div>

        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <div className="grid grid-cols-7 border-b border-gray-100">
            {DAY_KEYS.map((d) => (
              <div key={d} className="py-2 text-center text-xs font-semibold text-gray-400 uppercase tracking-wider">
                {tChanges(`days.${d}` as 'days.mon')}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7">
            {grid.map((day, i) => {
              const key = toDateKey(day);
              const isCurrentMonth = day.getMonth() === viewMonth;
              const isToday = key === todayKey;
              const isSelected = key === selectedKey;
              const isBlackout = blackoutDays.has(key);
              const inWindow = Boolean(highlightStart) && dayInScheduleRange(key, highlightStart || '', highlightEnd || '');
              const dayChanges = changesByDay.get(key) ?? [];
              const isWeekend = day.getDay() === 0 || day.getDay() === 6;

              return (
                <div
                  key={key}
                  onClick={() => onSelectDay(key)}
                  className={[
                    compact ? 'min-h-[72px]' : 'min-h-[90px]',
                    'p-1.5 border-b border-r border-gray-100 cursor-pointer transition-colors',
                    i % 7 === 6 ? 'border-r-0' : '',
                    i >= 35 ? 'border-b-0' : '',
                    isSelected ? 'bg-primary/10' : inWindow ? 'bg-primary/5' : isBlackout ? 'bg-red-50' : isWeekend ? 'bg-gray-50/50' : 'bg-white',
                    !isSelected && 'hover:bg-gray-50',
                  ].filter(Boolean).join(' ')}
                >
                  <div className="flex items-center justify-between mb-1">
                    <span
                      className={[
                        'w-6 h-6 flex items-center justify-center rounded-full text-xs font-medium',
                        isToday
                          ? 'text-white font-bold'
                          : isCurrentMonth
                            ? 'text-gray-800'
                            : 'text-gray-300',
                      ].join(' ')}
                      style={isToday ? { backgroundColor: 'var(--color-primary)' } : {}}
                    >
                      {day.getDate()}
                    </span>
                    {isBlackout && (
                      <span className="text-[9px] font-semibold text-red-500 uppercase tracking-wider leading-none">{tChanges('blackout')}</span>
                    )}
                  </div>

                  <div className="space-y-0.5">
                    {dayChanges.slice(0, compact ? 2 : 3).map((c) => (
                      <div
                        key={c.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (onOpenChange) onOpenChange(c.id);
                          else onSelectDay(key);
                        }}
                        className={`flex items-center gap-1 px-1.5 py-0.5 rounded-sm text-[10px] font-medium truncate border cursor-pointer hover:opacity-80 ${RISK_BG[c.risk_level] || 'bg-gray-50 border-gray-200'} ${c.id === currentChangeId ? 'ring-1 ring-primary' : ''}`}
                        title={`${c.number} — ${c.title}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${RISK_COLOR[c.risk_level] || 'bg-gray-400'}`} />
                        <span className={`truncate ${RISK_TEXT[c.risk_level] || 'text-gray-700'}`}>{c.number}</span>
                      </div>
                    ))}
                    {dayChanges.length > (compact ? 2 : 3) && (
                      <p className="text-[10px] text-gray-400 pl-1">{tChanges('moreChanges', { count: dayChanges.length - (compact ? 2 : 3) })}</p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-4 mt-3 px-1 flex-wrap">
          {Object.entries(RISK_COLOR).map(([level, cls]) => (
            <div key={level} className="flex items-center gap-1.5">
              <span className={`w-2.5 h-2.5 rounded-full ${cls}`} />
              <span className="text-xs text-gray-500 capitalize">{tChanges(`riskLevels.${level === 'very_high' ? 'veryHigh' : level}` as 'riskLevels.low')}</span>
            </div>
          ))}
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-red-100 border border-red-200" />
            <span className="text-xs text-gray-500">{tChanges('blackout')}</span>
          </div>
        </div>
      </div>

      <div className="w-full xl:w-72 shrink-0 space-y-4">
        {selectedKey && (
          <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
            <div className="px-4 py-3 border-b border-gray-100 bg-gray-50/60">
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
                {formatDate(new Date(selectedKey + 'T12:00:00'))}
              </p>
            </div>

            {selectedBlackouts.length > 0 && (
              <div className="px-4 py-3 border-b border-gray-100 bg-red-50">
                {selectedBlackouts.map((b) => (
                  <div key={b.id}>
                    <p className="text-xs font-semibold text-red-700">{b.name}</p>
                    {b.reason && <p className="text-xs text-red-500 mt-0.5">{b.reason}</p>}
                  </div>
                ))}
              </div>
            )}

            {selectedChanges.length === 0 ? (
              <div className="px-4 py-8 text-center">
                <p className="text-sm text-gray-400">{tChanges('noChangesScheduled')}</p>
              </div>
            ) : (
              <div className="divide-y divide-gray-50 max-h-96 overflow-y-auto">
                {selectedChanges.map((c) => {
                  const body = (
                    <>
                      <div className="flex items-center gap-2 mb-1">
                        <span className={`w-2 h-2 rounded-full shrink-0 ${RISK_COLOR[c.risk_level] || 'bg-gray-400'}`} />
                        <span className="text-xs font-mono text-gray-500">{c.number}</span>
                        {c.id === currentChangeId && (
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-primary">{tChanges('thisChange')}</span>
                        )}
                        <Badge value={c.status} className="ml-auto" />
                      </div>
                      <p className="text-sm font-medium text-gray-900 leading-snug">{c.title}</p>
                      <p className="text-xs text-gray-400 mt-1">
                        {c.scheduled_start ? formatDateTime(c.scheduled_start) : tChanges('noStartTime')}
                        {c.scheduled_end ? ` → ${formatDateTime(c.scheduled_end)}` : ''}
                      </p>
                      {(c.conflict_count ?? 0) > 0 && (
                        <p className="text-xs text-red-600 mt-1 font-medium">{tChanges('conflictCount', { count: c.conflict_count ?? 0 })}</p>
                      )}
                    </>
                  );
                  if (onOpenChange) {
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => onOpenChange(c.id)}
                        className="block w-full text-left px-4 py-3 hover:bg-gray-50 transition-colors"
                      >
                        {body}
                      </button>
                    );
                  }
                  return (
                    <div key={c.id} className="px-4 py-3">
                      {body}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-100 bg-gray-50/60">
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">{tChanges('blackoutWindows')}</p>
          </div>
          {blackouts.length === 0 ? (
            <div className="px-4 py-6 text-center">
              <p className="text-sm text-gray-400">{tChanges('noBlackoutWindows')}</p>
            </div>
          ) : (
            <div className="divide-y divide-gray-50 max-h-64 overflow-y-auto">
              {blackouts.map((b) => (
                <div key={b.id} className="px-4 py-3">
                  <p className="text-sm font-medium text-red-700">{b.name}</p>
                  <p className="text-xs text-gray-500 mt-0.5">
                    {formatDate(b.start_date)} — {formatDate(b.end_date)}
                  </p>
                  {b.reason && <p className="text-xs text-gray-400 mt-0.5">{b.reason}</p>}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
