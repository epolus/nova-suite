/* SPDX-License-Identifier: AGPL-3.0-only */
import { useState } from 'react';
import { useTranslations } from 'use-intl';
import Spinner from '../../components/Spinner';
import UserDateTimeInput from '../../components/UserDateTimeInput';
import { Button } from '../../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import { ChangeCalendarBoard } from './ChangeCalendarBoard';
import {
  DEFAULT_END_TIME,
  DEFAULT_START_TIME,
  datePart,
  ensureScheduleOrder,
  monthFromSchedule,
  toDateKey,
  toDateTimeLocal,
  withCalendarDay,
} from './changeCalendarUtils';
import { useChangeCalendarMonth } from './useChangeCalendar';

export function ChangeScheduleCalendarDialog({
  open,
  field,
  scheduledStart,
  scheduledEnd,
  currentChangeId,
  onOpenChange,
  onApply,
}: {
  open: boolean;
  field: 'start' | 'end';
  scheduledStart: string;
  scheduledEnd: string;
  currentChangeId?: string | null;
  onOpenChange: (open: boolean) => void;
  onApply: (next: { scheduled_start: string; scheduled_end: string }) => void;
}) {
  const tChanges = useTranslations('pages.changes');
  const tActions = useTranslations('common.actions');
  const [activeField, setActiveField] = useState<'start' | 'end'>(field);
  const [draftStart, setDraftStart] = useState(scheduledStart);
  const [draftEnd, setDraftEnd] = useState(scheduledEnd);
  const initialMonth = monthFromSchedule(field === 'end' ? scheduledEnd || scheduledStart : scheduledStart || scheduledEnd);
  const [viewYear, setViewYear] = useState(initialMonth.year);
  const [viewMonth, setViewMonth] = useState(initialMonth.month);
  const [selectedKey, setSelectedKey] = useState<string | null>(
    datePart(field === 'end' ? scheduledEnd || scheduledStart : scheduledStart || scheduledEnd) || toDateKey(new Date()),
  );
  const openKey = open ? `${field}|${scheduledStart}|${scheduledEnd}` : '';
  const [seenOpenKey, setSeenOpenKey] = useState(openKey);
  const { loading, items, blackouts } = useChangeCalendarMonth(viewYear, viewMonth, open);

  if (openKey !== seenOpenKey) {
    setSeenOpenKey(openKey);
    if (open) {
      setActiveField(field);
      setDraftStart(toDateTimeLocal(scheduledStart));
      setDraftEnd(toDateTimeLocal(scheduledEnd));
      const focus = field === 'end' ? scheduledEnd || scheduledStart : scheduledStart || scheduledEnd;
      const month = monthFromSchedule(focus);
      setViewYear(month.year);
      setViewMonth(month.month);
      setSelectedKey(datePart(focus) || toDateKey(new Date()));
    }
  }

  const applyDraft = (start: string, end: string, field: 'start' | 'end') => {
    const ordered = ensureScheduleOrder(start, end, field);
    setDraftStart(ordered.start);
    setDraftEnd(ordered.end);
    const focus = field === 'end' ? ordered.end || ordered.start : ordered.start || ordered.end;
    const key = datePart(focus);
    if (key) {
      setSelectedKey(key);
      const month = monthFromSchedule(focus);
      setViewYear(month.year);
      setViewMonth(month.month);
    }
  };

  const pickDay = (key: string) => {
    setSelectedKey(key);
    if (activeField === 'start') {
      applyDraft(withCalendarDay(draftStart, key, DEFAULT_START_TIME), draftEnd, 'start');
      return;
    }
    applyDraft(draftStart, withCalendarDay(draftEnd, key, DEFAULT_END_TIME), 'end');
  };

  const prevMonth = () => {
    if (viewMonth === 0) { setViewYear((y) => y - 1); setViewMonth(11); }
    else setViewMonth((m) => m - 1);
  };
  const nextMonth = () => {
    if (viewMonth === 11) { setViewYear((y) => y + 1); setViewMonth(0); }
    else setViewMonth((m) => m + 1);
  };
  const goToday = () => {
    const now = new Date();
    setViewYear(now.getFullYear());
    setViewMonth(now.getMonth());
    pickDay(toDateKey(now));
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-6xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{tChanges('pickScheduleTitle')}</DialogTitle>
          <DialogDescription>{tChanges('pickScheduleDescription')}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant={activeField === 'start' ? 'default' : 'outline'}
            onClick={() => setActiveField('start')}
          >
            {tChanges('scheduledStart')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={activeField === 'end' ? 'default' : 'outline'}
            onClick={() => setActiveField('end')}
          >
            {tChanges('scheduledEnd')}
          </Button>
        </div>

        {loading ? <Spinner /> : (
          <ChangeCalendarBoard
            items={items}
            blackouts={blackouts}
            viewYear={viewYear}
            viewMonth={viewMonth}
            selectedKey={selectedKey}
            onSelectDay={pickDay}
            onPrevMonth={prevMonth}
            onNextMonth={nextMonth}
            onToday={goToday}
            highlightStart={draftStart}
            highlightEnd={draftEnd}
            currentChangeId={currentChangeId}
            compact
          />
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">{tChanges('scheduledStart')}</label>
            <UserDateTimeInput
              value={draftStart}
              onChange={(next) => applyDraft(next, draftEnd, 'start')}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
              ariaLabel={tChanges('scheduledStart')}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">{tChanges('scheduledEnd')}</label>
            <UserDateTimeInput
              value={draftEnd}
              onChange={(next) => applyDraft(draftStart, next, 'end')}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
              ariaLabel={tChanges('scheduledEnd')}
            />
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>{tActions('cancel')}</Button>
          <Button
            type="button"
            onClick={() => {
              onApply({ scheduled_start: draftStart, scheduled_end: draftEnd });
              onOpenChange(false);
            }}
          >
            {tChanges('applySchedule')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
