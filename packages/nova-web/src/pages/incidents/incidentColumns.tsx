/* SPDX-License-Identifier: AGPL-3.0-only */
import { Link } from 'react-router';
import type { Incident } from '../../api/client';
import Badge from '../../components/Badge';
import { type DataColumnDef } from '../../components/DataTable';
import { formatDate } from '../../utils/dateTime';
import { compactDuration, slaClock, type SlaClockState } from '../../utils/slaDisplay';
import { toneClass, type Tone } from '../../components/ui/tones';
import type { useFieldLabel, usePriorityLabel } from '@/i18n/hooks';

export type IncidentListLabels = {
  field: ReturnType<typeof useFieldLabel>;
  priority: ReturnType<typeof usePriorityLabel>;
  emDash: string;
  sla: Record<SlaClockState, string>;
  slaOverdue: (duration: string) => string;
  slaLeft: (duration: string) => string;
    unassigned?: string;
    channel?: string;
    company?: string;
};

const SLA_TONE: Record<SlaClockState, Tone> = {
  breached: 'danger',
  at_risk: 'warning',
  on_track: 'success',
  paused: 'neutral',
  none: 'neutral',
};

function slaDetail(state: SlaClockState, remainingMs: number | null, labels: IncidentListLabels): string | null {
  if (remainingMs == null) return null;
  if (state === 'breached' && remainingMs < 0) return labels.slaOverdue(compactDuration(remainingMs));
  if (state === 'at_risk' || state === 'on_track') return labels.slaLeft(compactDuration(remainingMs));
  return null;
}

export function buildColumns(
  listParams: Record<string, string>,
  labels: IncidentListLabels,
  now = Date.now(),
): DataColumnDef<Incident>[] {
  return [
  {
    key: 'number',
    label: labels.field('number'),
    sortable: true,
    defaultVisible: true,
    render: (inc) => (
      <Link
        to={`/incidents/${inc.id}`}
        state={{ listParams }}
        className="font-medium text-primary hover:text-primary/80"
        onClick={(e) => e.stopPropagation()}
      >
        {inc.number}
      </Link>
    ),
  },
  {
    key: 'title',
    label: labels.field('title'),
    sortable: true,
    defaultVisible: true,
    className: 'max-w-xs truncate',
    render: (inc) => <span className="text-foreground">{inc.title}</span>,
  },
  {
    key: 'priority',
    label: labels.field('priority'),
    sortable: true,
    defaultVisible: true,
    render: (inc) => (
      <span
        className={`text-xs font-bold ${
          inc.priority <= 2 ? 'text-red-600' : inc.priority === 3 ? 'text-yellow-600' : 'text-gray-500'
        }`}
      >
        {labels.priority(inc.priority)}
      </span>
    ),
  },
  {
    key: 'status',
    label: labels.field('status'),
    sortable: true,
    defaultVisible: true,
    render: (inc) => <Badge value={inc.status} />,
  },
  {
    key: 'assigned_to_name',
    label: labels.field('assignedTo'),
    sortable: true,
    defaultVisible: true,
    render: (inc) => <span className="text-gray-500">{inc.assigned_to_name || labels.unassigned || labels.emDash}</span>,
  },
  {
    key: 'impact',
    label: labels.field('impact'),
    sortable: true,
    defaultVisible: false,
    render: (inc) => <span className="capitalize text-gray-600">{inc.impact}</span>,
  },
  {
    key: 'urgency',
    label: labels.field('urgency'),
    sortable: true,
    defaultVisible: false,
    render: (inc) => <span className="capitalize text-gray-600">{inc.urgency}</span>,
  },
  {
    key: 'category',
    label: labels.field('category'),
    sortable: true,
    defaultVisible: false,
    render: (inc) => <span className="text-gray-500">{inc.category || labels.emDash}</span>,
  },
  {
    key: 'assignment_group_name',
    label: labels.field('assignmentGroup'),
    sortable: true,
    defaultVisible: false,
    render: (inc) => <span className="text-gray-500">{inc.assignment_group_name || labels.emDash}</span>,
  },
  {
    key: 'sla',
    label: labels.field('sla'),
    sortable: true,
    defaultVisible: true,
    render: (inc) => {
      const clock = slaClock(
        { dueAt: inc.sla_due_at, breached: inc.sla_breached, pausedAt: inc.sla_paused_at },
        now,
      );
      if (clock.state === 'none') return <span className="text-muted-foreground">{labels.emDash}</span>;
      const detail = slaDetail(clock.state, clock.remainingMs, labels);
      return (
        <span className="inline-flex flex-col">
          <span className={`inline-flex w-fit rounded-full border px-2 py-0.5 text-xs font-medium ${toneClass(SLA_TONE[clock.state])}`}>
            {labels.sla[clock.state]}
          </span>
          {detail ? <span className="mt-0.5 text-xs text-muted-foreground">{detail}</span> : null}
        </span>
      );
    },
  },
  {
    key: 'opened_via',
    label: labels.channel || labels.field('name'),
    sortable: true,
    defaultVisible: false,
    render: (inc) => <span className="text-gray-500">{inc.opened_via || labels.emDash}</span>,
  },
  {
    key: 'company_name',
    label: labels.company || labels.field('name'),
    sortable: true,
    defaultVisible: false,
    render: (inc) => <span className="text-gray-500">{inc.company_name || labels.emDash}</span>,
  },
  {
    key: 'created_at',
    label: labels.field('created'),
    sortable: true,
    defaultVisible: true,
    render: (inc) => (
      <span className="text-gray-500 text-xs">{formatDate(inc.created_at)}</span>
    ),
  },
  {
    key: 'updated_at',
    label: labels.field('updated'),
    sortable: true,
    defaultVisible: false,
    render: (inc) => (
      <span className="text-gray-500 text-xs">{formatDate(inc.updated_at)}</span>
    ),
  },
  ];
}
