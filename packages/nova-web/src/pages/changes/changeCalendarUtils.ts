/* SPDX-License-Identifier: AGPL-3.0-only */
import type { Change, ChangeBlackout } from '@/api/client';

export const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export const DEFAULT_START_TIME = '09:00';
export const DEFAULT_END_TIME = '10:00';

export const RISK_COLOR: Record<string, string> = {
  low: 'bg-emerald-500',
  medium: 'bg-yellow-500',
  high: 'bg-orange-500',
  very_high: 'bg-red-500',
};

export const RISK_TEXT: Record<string, string> = {
  low: 'text-emerald-700',
  medium: 'text-yellow-700',
  high: 'text-orange-700',
  very_high: 'text-red-700',
};

export const RISK_BG: Record<string, string> = {
  low: 'bg-emerald-50 border-emerald-200',
  medium: 'bg-yellow-50 border-yellow-200',
  high: 'bg-orange-50 border-orange-200',
  very_high: 'bg-red-50 border-red-200',
};

export function toDateKey(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function isoToLocal(iso: string) {
  return new Date(iso);
}

export function dayStart(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function addDays(d: Date, n: number) {
  const r = new Date(d);
  r.setDate(r.getDate() + n);
  return r;
}

export function dateKeyToLocalDay(key: string) {
  return dayStart(new Date(`${key}T00:00:00`));
}

export function buildGrid(year: number, month: number): Date[] {
  const first = new Date(year, month, 1);
  const startDow = (first.getDay() + 6) % 7;
  const start = addDays(first, -startDow);
  const grid: Date[] = [];
  for (let i = 0; i < 42; i++) grid.push(addDays(start, i));
  return grid;
}

export function indexChangesByDay(items: Change[]) {
  const map = new Map<string, Change[]>();
  for (const c of items) {
    if (!c.scheduled_start) continue;
    const start = dayStart(isoToLocal(c.scheduled_start));
    const end = c.scheduled_end ? dayStart(isoToLocal(c.scheduled_end)) : start;
    let cursor = start;
    while (cursor <= end) {
      const key = toDateKey(cursor);
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(c);
      cursor = addDays(cursor, 1);
    }
  }
  return map;
}

export function indexBlackoutDays(blackouts: ChangeBlackout[]) {
  const set = new Set<string>();
  for (const b of blackouts) {
    const start = dayStart(isoToLocal(b.start_date));
    const end = dayStart(isoToLocal(b.end_date));
    let cursor = start;
    while (cursor <= end) {
      set.add(toDateKey(cursor));
      cursor = addDays(cursor, 1);
    }
  }
  return set;
}

export function blackoutsOnDay(blackouts: ChangeBlackout[], selectedKey: string) {
  const d = dateKeyToLocalDay(selectedKey);
  return blackouts.filter((b) => {
    const s = dayStart(isoToLocal(b.start_date));
    const e = dayStart(isoToLocal(b.end_date));
    return d >= s && d <= e;
  });
}

export function toDateTimeLocal(value: string): string {
  if (!value) return '';
  if (value.length >= 16 && value[10] === 'T') return value.slice(0, 16);
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())}T${pad(parsed.getHours())}:${pad(parsed.getMinutes())}`;
}

export function datePart(value: string): string | null {
  const local = toDateTimeLocal(value);
  return local.length >= 10 ? local.slice(0, 10) : null;
}

export function timePart(value: string, fallback: string): string {
  const local = toDateTimeLocal(value);
  return local.length >= 16 ? local.slice(11, 16) : fallback;
}

export function withCalendarDay(value: string, dayKey: string, fallbackTime: string): string {
  return `${dayKey}T${timePart(value, fallbackTime)}`;
}

export function ensureScheduleOrder(
  start: string,
  end: string,
  field: 'start' | 'end',
): { start: string; end: string } {
  if (!start || !end) return { start, end };
  if (new Date(end).getTime() >= new Date(start).getTime()) return { start, end };
  if (field === 'start') return { start, end: shiftLocalHours(start, 1) };
  return { start: shiftLocalHours(end, -1), end };
}

export function shiftLocalHours(value: string, hours: number): string {
  const local = toDateTimeLocal(value);
  const parsed = new Date(local);
  parsed.setHours(parsed.getHours() + hours);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())}T${pad(parsed.getHours())}:${pad(parsed.getMinutes())}`;
}

export function monthFromSchedule(value: string, fallback = new Date()): { year: number; month: number } {
  const key = datePart(value);
  if (!key) return { year: fallback.getFullYear(), month: fallback.getMonth() };
  const d = new Date(`${key}T12:00:00`);
  return { year: d.getFullYear(), month: d.getMonth() };
}

export function dayInScheduleRange(dayKey: string, start: string, end: string): boolean {
  const startKey = datePart(start);
  if (!startKey) return false;
  const endKey = datePart(end) || startKey;
  return dayKey >= startKey && dayKey <= endKey;
}
