/* SPDX-License-Identifier: AGPL-3.0-only */
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useTranslations } from 'use-intl';
import PageHeader from '../../components/PageHeader';
import Spinner from '../../components/Spinner';
import { ChangeCalendarBoard } from './ChangeCalendarBoard';
import { toDateKey } from './changeCalendarUtils';
import { useChangeCalendarMonth } from './useChangeCalendar';

export default function ChangeCalendarPage() {
  const navigate = useNavigate();
  const tChanges = useTranslations('pages.changes');
  const now = new Date();
  const [viewYear, setViewYear] = useState(now.getFullYear());
  const [viewMonth, setViewMonth] = useState(now.getMonth());
  const [selectedKey, setSelectedKey] = useState<string | null>(toDateKey(now));
  const { loading, items, blackouts } = useChangeCalendarMonth(viewYear, viewMonth);

  const prevMonth = () => {
    if (viewMonth === 0) { setViewYear((y) => y - 1); setViewMonth(11); }
    else setViewMonth((m) => m - 1);
  };
  const nextMonth = () => {
    if (viewMonth === 11) { setViewYear((y) => y + 1); setViewMonth(0); }
    else setViewMonth((m) => m + 1);
  };
  const goToday = () => {
    setViewYear(now.getFullYear());
    setViewMonth(now.getMonth());
    setSelectedKey(toDateKey(now));
  };

  if (loading) return <Spinner />;

  return (
    <>
      <PageHeader
        title={tChanges('calendar')}
        description={tChanges('calendarDescription')}
        action={
          <Link to="/changes" className="px-3 py-2 border border-gray-300 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-50">
            {tChanges('backToChanges')}
          </Link>
        }
      />
      <ChangeCalendarBoard
        items={items}
        blackouts={blackouts}
        viewYear={viewYear}
        viewMonth={viewMonth}
        selectedKey={selectedKey}
        onSelectDay={setSelectedKey}
        onPrevMonth={prevMonth}
        onNextMonth={nextMonth}
        onToday={goToday}
        onOpenChange={(id) => navigate(`/changes/${id}`)}
      />
    </>
  );
}
