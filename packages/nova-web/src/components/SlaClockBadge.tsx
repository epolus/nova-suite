/* SPDX-License-Identifier: AGPL-3.0-only */
import { useState } from 'react';
import { useTranslations } from 'use-intl';
import { compactDuration, slaClock, type SlaClockState } from '../utils/slaDisplay';
import { toneClass, type Tone } from './ui/tones';

const SLA_TONE: Record<SlaClockState, Tone> = {
  breached: 'danger',
  at_risk: 'warning',
  on_track: 'success',
  paused: 'neutral',
  none: 'neutral',
};

export default function SlaClockBadge({
  dueAt,
  breached,
  pausedAt,
  now,
}: {
  dueAt?: string | null;
  breached?: boolean;
  pausedAt?: string | null;
  now?: number;
}) {
  const t = useTranslations('common.sla');
  const tTable = useTranslations('common.table');
  const [mountedAt] = useState(() => Date.now());
  const clock = slaClock(
    { dueAt: dueAt ?? null, breached: Boolean(breached), pausedAt },
    now ?? mountedAt,
  );
  if (clock.state === 'none') return <span className="text-muted-foreground">{tTable('emDash')}</span>;
  const detail = clock.remainingMs == null
    ? null
    : clock.state === 'breached' && clock.remainingMs < 0
      ? t('overdue', { duration: compactDuration(clock.remainingMs) })
      : clock.state === 'at_risk' || clock.state === 'on_track'
        ? t('left', { duration: compactDuration(clock.remainingMs) })
        : null;
  const label = clock.state === 'at_risk'
    ? t('atRisk')
    : clock.state === 'on_track'
      ? t('onTrack')
      : t(clock.state);
  return (
    <span className="inline-flex flex-col">
      <span className={`inline-flex w-fit rounded-full border px-2 py-0.5 text-xs font-medium ${toneClass(SLA_TONE[clock.state])}`}>
        {label}
      </span>
      {detail ? <span className="mt-0.5 text-xs text-muted-foreground">{detail}</span> : null}
    </span>
  );
}
