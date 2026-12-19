/* SPDX-License-Identifier: AGPL-3.0-only */
import { useEffect, useMemo } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'use-intl';
import { incidents as incidentsApi, serviceHealth, type ServiceHealthState } from '@/api/client';
import PageHeader from '@/components/PageHeader';
import Spinner from '@/components/Spinner';
import { Badge } from '@/components/ui/badge';
import { queryKeys } from '@/hooks/queries/keys';
import { formatDateTime } from '@/utils/dateTime';
import { useAuth } from '@/context/AuthContext';
import { canViewAlerts } from '@/utils/roles';
import ServiceHealthCharts from './ServiceHealthCharts';

const SEVERITIES: Array<ServiceHealthState | 'all'> = ['all', 'critical', 'warning', 'ok'];
const REFRESH_MS = 30_000;

function healthVariant(health: ServiceHealthState): 'destructive' | 'outline' | 'secondary' {
  if (health === 'critical') return 'destructive';
  if (health === 'warning') return 'outline';
  return 'secondary';
}

export default function ServiceHealthPage() {
  const t = useTranslations('pages.serviceHealth');
  const navigate = useNavigate();
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const severity = (params.get('severity') as ServiceHealthState | 'all' | null) ?? 'all';
  const groupId = params.get('group') ?? '';
  const companyId = params.get('company') ?? '';
  const selectedId = params.get('service') ?? '';

  const listParams = useMemo(() => ({
    assignment_group_id: groupId,
    company_id: companyId,
  }), [groupId, companyId]);

  const listQuery = useQuery({
    queryKey: queryKeys.serviceHealth.list({
      assignment_group_id: listParams.assignment_group_id,
      company_id: listParams.company_id,
    }),
    queryFn: () => serviceHealth.list({
      severity: 'all',
      assignment_group_id: listParams.assignment_group_id || undefined,
      company_id: listParams.company_id || undefined,
    }),
    refetchInterval: REFRESH_MS,
  });

  const detailQuery = useQuery({
    queryKey: queryKeys.serviceHealth.detail(selectedId, companyId, groupId),
    queryFn: () => serviceHealth.get(selectedId, {
      companyId: companyId || undefined,
      assignmentGroupId: groupId || undefined,
    }),
    enabled: Boolean(selectedId),
    refetchInterval: REFRESH_MS,
  });

  const groupsQuery = useQuery({
    queryKey: queryKeys.incidents.assignmentGroups(),
    queryFn: () => incidentsApi.assignmentGroups(),
  });
  const companiesQuery = useQuery({
    queryKey: ['incidents', 'companies'],
    queryFn: () => incidentsApi.companies(),
  });

  function update(next: Record<string, string>) {
    const merged = new URLSearchParams(params);
    for (const [key, value] of Object.entries(next)) {
      if (value) merged.set(key, value);
      else merged.delete(key);
    }
    setParams(merged, { replace: true });
  }

  const scopedItems = useMemo(() => listQuery.data?.items ?? [], [listQuery.data?.items]);
  const serviceItems = selectedId
    ? scopedItems.filter((item) => item.id === selectedId)
    : scopedItems;
  const activeSeverity = SEVERITIES.includes(severity) ? severity : 'all';
  const items = activeSeverity === 'all'
    ? serviceItems
    : serviceItems.filter((item) => item.health === activeSeverity);
  const breakdown = { critical: 0, warning: 0, ok: 0 };
  for (const item of serviceItems) breakdown[item.health] += 1;

  useEffect(() => {
    if (!selectedId || listQuery.isLoading) return;
    if (scopedItems.some((item) => item.id === selectedId)) return;
    const merged = new URLSearchParams(params);
    merged.delete('service');
    setParams(merged, { replace: true });
  }, [selectedId, scopedItems, listQuery.isLoading, params, setParams]);
  const detail = detailQuery.data?.service;
  const canOpenAlerts = canViewAlerts(user?.roles);

  return (
    <>
      <PageHeader title={t('title')} description={t('description')} />
      <p className="mb-3 text-sm text-muted-foreground">{t('filterHint')}</p>
      <div className="mb-4 flex flex-wrap gap-2">
        {SEVERITIES.map((value) => {
          const count = value === 'all'
            ? breakdown.critical + breakdown.warning + breakdown.ok
            : breakdown[value];
          const active = (SEVERITIES.includes(severity) ? severity : 'all') === value;
          return (
            <button
              key={value}
              type="button"
              onClick={() => update({ severity: value === 'all' ? '' : value })}
              className={`rounded-full px-3 py-1.5 text-xs font-medium ${
                active ? 'bg-primary text-primary-foreground' : 'border border-border bg-card text-muted-foreground'
              }`}
            >
              {t(`severity.${value}`)} · {count}
            </button>
          );
        })}
      </div>
      <div className="mb-4 flex flex-col gap-2 md:flex-row">
        <select
          className="h-9 rounded-md border border-border bg-card px-2 text-sm"
          value={scopedItems.some((item) => item.id === selectedId) ? selectedId : ''}
          aria-label={t('service')}
          onChange={(event) => update({ service: event.target.value })}
        >
          <option value="">{t('allServices')}</option>
          {scopedItems.map((item) => (
            <option key={item.id} value={item.id}>{item.name}</option>
          ))}
        </select>
        <select
          className="h-9 rounded-md border border-border bg-card px-2 text-sm"
          value={groupId}
          aria-label={t('group')}
          onChange={(event) => update({ group: event.target.value })}
        >
          <option value="">{t('allGroups')}</option>
          {(groupsQuery.data?.assignment_groups ?? []).map((group) => (
            <option key={group.id} value={group.id}>{group.name}</option>
          ))}
        </select>
        <select
          className="h-9 rounded-md border border-border bg-card px-2 text-sm"
          value={companyId}
          aria-label={t('company')}
          onChange={(event) => update({ company: event.target.value })}
        >
          <option value="">{t('allCompanies')}</option>
          {(companiesQuery.data?.companies ?? []).map((company) => (
            <option key={company.id} value={company.id}>{company.name}</option>
          ))}
        </select>
      </div>

      {!listQuery.isLoading && !listQuery.error && (
        <ServiceHealthCharts
          items={serviceItems}
          breakdown={breakdown}
          labels={{
            mix: t('chartMix'),
            load: t('chartLoad'),
            empty: t('chartEmpty'),
            critical: t('severity.critical'),
            warning: t('severity.warning'),
            ok: t('severity.ok'),
            open: t('chartOpen'),
            sla: t('slaBreached'),
            alerts: t('alerts'),
          }}
          onSeverity={(value) => update({ severity: value })}
          onService={(id) => update({ service: id })}
        />
      )}

      {listQuery.isLoading ? <Spinner /> : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
          <div className="space-y-2">
            {listQuery.error && <p className="text-sm text-destructive">{t('loadFailed')}</p>}
            {items.length === 0 && !listQuery.error && (
              <p className="text-sm text-muted-foreground">{t('empty')}</p>
            )}
            {items.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => update({ service: item.id })}
                className={`w-full rounded-md border p-3 text-left ${
                  item.id === selectedId ? 'border-primary bg-muted/40' : 'border-border bg-card'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{item.name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {item.assignment_group_name || t('noGroup')}
                    </p>
                  </div>
                  <Badge variant={healthVariant(item.health)}>{t(`severity.${item.health}`)}</Badge>
                </div>
                <p className="mt-2 text-xs text-muted-foreground">
                  {t('counts', {
                    incidents: item.open_incidents,
                    sla: item.sla_breached,
                    alerts: item.firing_alerts,
                    majors: item.major_incidents,
                  })}
                </p>
              </button>
            ))}
          </div>

          <aside className="rounded-md border border-border bg-card p-4">
            {!selectedId && <p className="text-sm text-muted-foreground">{t('selectService')}</p>}
            {selectedId && detailQuery.isLoading && <Spinner />}
            {selectedId && detailQuery.error && <p className="text-sm text-destructive">{t('loadFailed')}</p>}
            {detail && (
              <div className="space-y-4">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="text-lg font-semibold">{detail.name}</h2>
                    <Badge variant={healthVariant(detail.health)}>{t(`severity.${detail.health}`)}</Badge>
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">{detail.description || t('noDescription')}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{detail.assignment_group_name || t('noGroup')}</p>
                </div>

                <section>
                  <h3 className="mb-2 text-sm font-medium">{t('incidents')}</h3>
                  {detail.incidents.length === 0 && <p className="text-sm text-muted-foreground">{t('noIncidents')}</p>}
                  <ul className="space-y-1">
                    {detail.incidents.map((incident) => (
                      <li key={incident.id}>
                        <button
                          type="button"
                          className="w-full rounded px-2 py-1 text-left text-sm hover:bg-muted"
                          onClick={() => navigate(`/workbench?active=${incident.number}&tabs=${incident.number}`)}
                        >
                          <span className="font-mono text-xs">{incident.number}</span>
                          {' '}
                          {incident.title}
                          <span className="block text-xs text-muted-foreground">
                            P{incident.priority} · {incident.status}
                            {incident.sla_breached ? ` · ${t('slaBreached')}` : ''}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>

                <section>
                  <h3 className="mb-2 text-sm font-medium">{t('alerts')}</h3>
                  {!detail.alerts_visible && (
                    <p className="text-sm text-muted-foreground">
                      {t('alertsHidden', { count: detail.firing_alerts })}
                    </p>
                  )}
                  {detail.alerts_visible && detail.alerts.length === 0 && (
                    <p className="text-sm text-muted-foreground">{t('noAlerts')}</p>
                  )}
                  {detail.alerts_visible && (
                    <ul className="space-y-1">
                      {detail.alerts.map((alert) => (
                        <li key={alert.id}>
                          {canOpenAlerts ? (
                            <Link className="block rounded px-2 py-1 text-sm hover:bg-muted" to={`/alerts/${alert.id}`}>
                              <span className="font-mono text-xs">{alert.number}</span> {alert.title}
                              <span className="block text-xs text-muted-foreground">
                                {alert.severity}{alert.ci_name ? ` · ${alert.ci_name}` : ''}
                              </span>
                            </Link>
                          ) : (
                            <p className="px-2 py-1 text-sm">{alert.number} {alert.title}</p>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <section>
                  <h3 className="mb-2 text-sm font-medium">{t('changes')}</h3>
                  {detail.changes.length === 0 && <p className="text-sm text-muted-foreground">{t('noChanges')}</p>}
                  <ul className="space-y-1">
                    {detail.changes.map((change) => (
                      <li key={change.id}>
                        <Link className="block rounded px-2 py-1 text-sm hover:bg-muted" to={`/changes/${change.id}`}>
                          <span className="font-mono text-xs">{change.number}</span> {change.title}
                          <span className="block text-xs text-muted-foreground">
                            {change.status}
                            {change.scheduled_start ? ` · ${formatDateTime(change.scheduled_start)}` : ''}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              </div>
            )}
          </aside>
        </div>
      )}
    </>
  );
}
