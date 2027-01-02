/* SPDX-License-Identifier: AGPL-3.0-only */

export type BusinessHourWindow = {
  dayOfWeek: number;
  startTime: string;
  endTime: string;
};

export type BusinessCalendarData = {
  timezone: string;
  hours: BusinessHourWindow[];
  holidays: string[];
  /** Month-day keys (`MM-DD`) that repeat every year. */
  recurringHolidays?: string[];
};

function parseTimeToMinutes(value: string): number {
  const parts = String(value).split(':');
  const h = Number(parts[0] ?? 0);
  const m = Number(parts[1] ?? 0);
  const s = Number(parts[2] ?? 0);
  return h * 60 + m + s / 60;
}

function zonedParts(date: Date, timeZone: string): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  dayOfWeek: number;
  dateKey: string;
} {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    weekday: 'short',
  });
  const parts = Object.fromEntries(
    fmt.formatToParts(date).filter((p) => p.type !== 'literal').map((p) => [p.type, p.value]),
  ) as Record<string, string>;
  const weekdayMap: Record<string, number> = {
    Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6,
  };
  const year = Number(parts.year);
  const month = Number(parts.month);
  const day = Number(parts.day);
  return {
    year,
    month,
    day,
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
    dayOfWeek: weekdayMap[parts.weekday] ?? 0,
    dateKey: `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
  };
}

function zonedLocalToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  timeZone: string,
): Date {
  const utcGuess = Date.UTC(year, month - 1, day, hour, minute, second);
  const parts = zonedParts(new Date(utcGuess), timeZone);
  const asLocalMs = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  const offsetMs = asLocalMs - utcGuess;
  return new Date(utcGuess - offsetMs);
}

function nextCalendarDayUtc(
  year: number,
  month: number,
  day: number,
  timeZone: string,
): Date {
  const rollover = new Date(Date.UTC(year, month - 1, day + 1, 0, 0, 0));
  return zonedLocalToUtc(
    rollover.getUTCFullYear(),
    rollover.getUTCMonth() + 1,
    rollover.getUTCDate(),
    0, 0, 0,
    timeZone,
  );
}

/** Add `hours` using the given business calendar, or wall-clock if no usable calendar. */
export function addBusinessHours(
  from: Date,
  hours: number,
  calendar?: BusinessCalendarData | null,
): Date {
  if (!Number.isFinite(hours) || hours <= 0) return new Date(from.getTime());
  if (!calendar || !calendar.hours.length) {
    return new Date(from.getTime() + hours * 60 * 60 * 1000);
  }

  const timeZone = calendar.timezone || 'UTC';
  const holidaySet = new Set(calendar.holidays.map((h) => h.slice(0, 10)));
  const recurringHolidaySet = new Set((calendar.recurringHolidays || []).map((h) => h.slice(0, 5)));
  let remainingMs = hours * 60 * 60 * 1000;
  let cursor = new Date(from.getTime());
  const maxIterations = 366 * 24 * 60;
  let iterations = 0;

  while (remainingMs > 0 && iterations < maxIterations) {
    iterations += 1;
    const parts = zonedParts(cursor, timeZone);

    if (holidaySet.has(parts.dateKey) || recurringHolidaySet.has(parts.dateKey.slice(5))) {
      cursor = nextCalendarDayUtc(parts.year, parts.month, parts.day, timeZone);
      continue;
    }

    const windows = calendar.hours
      .filter((h) => h.dayOfWeek === parts.dayOfWeek)
      .map((h) => ({
        start: parseTimeToMinutes(h.startTime),
        end: parseTimeToMinutes(h.endTime),
      }))
      .filter((w) => w.end > w.start)
      .sort((a, b) => a.start - b.start);

    if (windows.length === 0) {
      cursor = nextCalendarDayUtc(parts.year, parts.month, parts.day, timeZone);
      continue;
    }

    const currentMinutes = parts.hour * 60 + parts.minute + parts.second / 60;
    let advanced = false;

    for (const window of windows) {
      if (currentMinutes >= window.end) continue;

      if (currentMinutes < window.start) {
        const startH = Math.floor(window.start / 60);
        const startM = Math.floor(window.start % 60);
        cursor = zonedLocalToUtc(parts.year, parts.month, parts.day, startH, startM, 0, timeZone);
        advanced = true;
        break;
      }

      const availableMs = (window.end - currentMinutes) * 60 * 1000;
      if (availableMs <= 0) continue;

      if (remainingMs <= availableMs) {
        cursor = new Date(cursor.getTime() + remainingMs);
        remainingMs = 0;
        advanced = true;
        break;
      }

      remainingMs -= availableMs;
      const endH = Math.floor(window.end / 60);
      const endM = Math.floor(window.end % 60);
      cursor = zonedLocalToUtc(parts.year, parts.month, parts.day, endH, endM, 0, timeZone);
      advanced = true;
      break;
    }

    if (!advanced) {
      cursor = nextCalendarDayUtc(parts.year, parts.month, parts.day, timeZone);
    }
  }

  return cursor;
}

export function dueIsoFromHours(
  hours: number,
  from: Date,
  calendar: BusinessCalendarData | null,
): string | null {
  if (!Number.isFinite(hours) || hours <= 0) return null;
  return addBusinessHours(from, hours, calendar).toISOString();
}
