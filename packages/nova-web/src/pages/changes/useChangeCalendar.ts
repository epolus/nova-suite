/* SPDX-License-Identifier: AGPL-3.0-only */
import { useEffect, useState } from 'react';
import { changes } from '@/api/client';
import type { Change, ChangeBlackout } from '@/api/client';

export function useChangeCalendarMonth(viewYear: number, viewMonth: number, enabled = true) {
  const viewKey = `${enabled}|${viewYear}|${viewMonth}`;
  const [prevViewKey, setPrevViewKey] = useState(viewKey);
  const [loading, setLoading] = useState(enabled);
  const [items, setItems] = useState<Change[]>([]);
  const [blackouts, setBlackouts] = useState<ChangeBlackout[]>([]);

  if (viewKey !== prevViewKey) {
    setPrevViewKey(viewKey);
    setLoading(enabled);
  }

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const from = new Date(viewYear, viewMonth - 1, 1).toISOString();
    const to = new Date(viewYear, viewMonth + 2, 0).toISOString();
    changes.calendar({ from, to }).then((res) => {
      if (cancelled) return;
      setItems(res.changes);
      setBlackouts(res.blackouts);
      setLoading(false);
    }).catch(() => {
      if (!cancelled) setLoading(false);
    });
    return () => { cancelled = true; };
  }, [viewYear, viewMonth, enabled]);

  return { loading, items, blackouts };
}
