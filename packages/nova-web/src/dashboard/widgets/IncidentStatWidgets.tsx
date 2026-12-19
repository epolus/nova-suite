/* SPDX-License-Identifier: AGPL-3.0-only */
import { useTranslations } from 'use-intl';
import { DashboardIcons } from '../icons';
import { useIncidentStats, useMyQueue } from '../hooks';
import type { DashboardWidgetProps } from '../types';
import { StatContent, WidgetLoadError } from './shared';

export default function OpenIncidentsStatWidget(_props: DashboardWidgetProps) {
  const t = useTranslations('pages.dashboard.stats');
  const { data, isLoading, isError, refetch } = useIncidentStats();

  if (isLoading) {
    return <div className="h-full animate-pulse rounded-lg bg-gray-100/80 dark:bg-gray-800/80" />;
  }
  if (isError || !data) {
    return (
      <WidgetLoadError onRetry={() => void refetch()} />
    );
  }

  return (
    <StatContent
      label={t('openIncidents')}
      value={data.open_total}
      accent="indigo"
      icon={<DashboardIcons.incident className="size-5" />}
      link="/incidents"
    />
  );
}

export function SlaBreachedStatWidget(_props: DashboardWidgetProps) {
  const t = useTranslations('pages.dashboard.stats');
  const { data, isLoading, isError, refetch } = useIncidentStats();

  if (isLoading) {
    return <div className="h-full animate-pulse rounded-lg bg-gray-100/80 dark:bg-gray-800/80" />;
  }
  if (isError || !data) {
    return (
      <WidgetLoadError onRetry={() => void refetch()} />
    );
  }

  return (
    <StatContent
      label={t('slaBreached')}
      value={data.sla_breached}
      accent="red"
      emphasize
      icon={<DashboardIcons.sla className="size-5" />}
      link="/incidents?sla_breached=true"
    />
  );
}

export function AssignedToMeStatWidget(_props: DashboardWidgetProps) {
  const t = useTranslations('pages.dashboard.stats');
  const { data: stats, isLoading: statsLoading, isError: statsError, refetch: refetchStats } = useIncidentStats();
  const { data: queue, isLoading: queueLoading, isError: queueError, refetch: refetchQueue } = useMyQueue(1);

  const isLoading = statsLoading || queueLoading;
  const isError = statsError || queueError;

  if (isLoading) {
    return <div className="h-full animate-pulse rounded-lg bg-gray-100/80 dark:bg-gray-800/80" />;
  }
  if (isError || !stats) {
    return (
      <WidgetLoadError
        onRetry={() => {
          void refetchStats();
          void refetchQueue();
        }}
      />
    );
  }

  const value = queue?.pagination.total || stats.assigned_to_me;

  return (
    <StatContent
      label={t('assignedToMe')}
      value={value}
      accent="emerald"
      icon={<DashboardIcons.queue className="size-5" />}
      link="/incidents?assigned_to_me=true"
      hint={t('assignedHint')}
    />
  );
}

function ExtraStat({
  label,
  value,
  link,
}: {
  label: string;
  value: number;
  link: string;
}) {
  return (
    <StatContent
      label={label}
      value={value}
      accent="violet"
      icon={<DashboardIcons.incident className="size-5" />}
      link={link}
    />
  );
}

export function UnassignedStatWidget(_props: DashboardWidgetProps) {
  const t = useTranslations('pages.dashboard.stats');
  const { data, isLoading, isError, refetch } = useIncidentStats();
  if (isLoading) return <div className="h-full animate-pulse rounded-lg bg-gray-100/80 dark:bg-gray-800/80" />;
  if (isError || !data) return <WidgetLoadError onRetry={() => void refetch()} />;
  return <ExtraStat label={t('unassigned')} value={data.unassigned ?? 0} link="/incidents?unassigned=true" />;
}

export function StaleIncidentsStatWidget(_props: DashboardWidgetProps) {
  const t = useTranslations('pages.dashboard.stats');
  const { data, isLoading, isError, refetch } = useIncidentStats();
  if (isLoading) return <div className="h-full animate-pulse rounded-lg bg-gray-100/80 dark:bg-gray-800/80" />;
  if (isError || !data) return <WidgetLoadError onRetry={() => void refetch()} />;
  return <ExtraStat label={t('stale_incidents')} value={data.stale_7d ?? 0} link="/incidents?stale=true" />;
}

export function AgingIncidentsStatWidget(_props: DashboardWidgetProps) {
  const t = useTranslations('pages.dashboard.stats');
  const { data, isLoading, isError, refetch } = useIncidentStats();
  if (isLoading) return <div className="h-full animate-pulse rounded-lg bg-gray-100/80 dark:bg-gray-800/80" />;
  if (isError || !data) return <WidgetLoadError onRetry={() => void refetch()} />;
  return <ExtraStat label={t('aging_incidents')} value={data.older_than_30d ?? 0} link="/incidents?aging=true" />;
}
