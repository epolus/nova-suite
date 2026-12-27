/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import {
  dayInScheduleRange,
  ensureScheduleOrder,
  monthFromSchedule,
  withCalendarDay,
} from './changeCalendarUtils';

describe('change calendar schedule helpers', () => {
  it('keeps the existing time when a calendar day is chosen', () => {
    expect(withCalendarDay('2027-03-10T14:30', '2027-03-18', '09:00')).toBe('2027-03-18T14:30');
    expect(withCalendarDay('', '2027-03-18', '09:00')).toBe('2027-03-18T09:00');
  });

  it('opens the calendar on the month of the current schedule', () => {
    expect(monthFromSchedule('2027-03-10T10:00', new Date('2026-12-27T10:00:00'))).toEqual({
      year: 2027,
      month: 2,
    });
  });

  it('marks every day in the selected window', () => {
    expect(dayInScheduleRange('2027-03-10', '2027-03-10T09:00', '2027-03-12T10:00')).toBe(true);
    expect(dayInScheduleRange('2027-03-13', '2027-03-10T09:00', '2027-03-12T10:00')).toBe(false);
  });

  it('keeps the end after the start when a day pick would invert the window', () => {
    expect(ensureScheduleOrder('2027-03-12T10:00', '2027-03-12T09:00', 'start')).toEqual({
      start: '2027-03-12T10:00',
      end: '2027-03-12T11:00',
    });
  });
});
