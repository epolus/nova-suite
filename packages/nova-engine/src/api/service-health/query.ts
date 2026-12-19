/* SPDX-License-Identifier: AGPL-3.0-only */
import type { PoolClient } from 'pg';
import { alertHealthBand, healthRank, scoreServiceHealth, type ServiceHealthState } from './score';

export type ServiceHealthFilters = {
  search: string;
  severity: ServiceHealthState | 'all';
  assignmentGroupId: string | null;
  companyId: string | null;
};

export type ServiceHealthItem = {
  id: string;
  name: string;
  description: string | null;
  assignment_group_id: string | null;
  assignment_group_name: string | null;
  health: ServiceHealthState;
  open_incidents: number;
  open_p1_p2: number;
  sla_breached: number;
  major_incidents: number;
  firing_alerts: number;
  critical_alerts: number;
  warning_alerts: number;
};

export type ServiceHealthAlert = {
  id: string;
  number: string;
  title: string;
  severity: string;
  configuration_item_id: string | null;
  ci_name: string | null;
  incident_id: string | null;
  incident_number: string | null;
};

export type ServiceHealthIncident = {
  id: string;
  number: string;
  title: string;
  status: string;
  priority: number;
  sla_due_at: string | null;
  sla_breached: boolean;
  company_name: string | null;
};

export type ServiceHealthChange = {
  id: string;
  number: string;
  title: string;
  status: string;
  scheduled_start: string | null;
  scheduled_end: string | null;
};

export type ServiceHealthDetail = ServiceHealthItem & {
  incidents: ServiceHealthIncident[];
  alerts: ServiceHealthAlert[];
  changes: ServiceHealthChange[];
  alerts_visible: boolean;
};

type AlertLink = {
  service_id: string;
  alert_id: string;
  number: string;
  title: string;
  severity: string;
  configuration_item_id: string | null;
  ci_name: string | null;
  incident_id: string | null;
  incident_number: string | null;
  company_id: string | null;
};

function asIso(value: unknown): string | null {
  if (value == null || value === '') return null;
  if (value instanceof Date) return value.toISOString();
  const parsed = new Date(String(value));
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function asCount(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

async function loadAlertLinks(client: PoolClient, companyId: string | null): Promise<AlertLink[]> {
  const result = await client.query(
    `SELECT service_id::text, alert_id::text, number, title, severity,
            configuration_item_id::text, ci_name, incident_id::text, incident_number, company_id::text
       FROM service_health_alert_links()
      WHERE ($1::uuid IS NULL OR company_id = $1::uuid)`,
    [companyId],
  );
  return result.rows as AlertLink[];
}

function incidentScopeSql(
  filters: { companyId: string | null; assignmentGroupId: string | null },
  params: unknown[],
  alias = 'i',
): string {
  let sql = '';
  if (filters.companyId) {
    params.push(filters.companyId);
    sql += ` AND ${alias}.company_id = $${params.length}`;
  }
  if (filters.assignmentGroupId) {
    params.push(filters.assignmentGroupId);
    sql += ` AND ${alias}.assignment_group_id = $${params.length}`;
  }
  return sql;
}

async function scopeAlertLinks(
  client: PoolClient,
  companyId: string | null,
  assignmentGroupId: string | null,
): Promise<AlertLink[]> {
  const links = await loadAlertLinks(client, companyId);
  if (!assignmentGroupId) return links;
  const incidentIds = [...new Set(links.map((link) => link.incident_id).filter((id): id is string => Boolean(id)))];
  if (incidentIds.length === 0) return [];
  const result = await client.query(
    `SELECT id::text AS id
       FROM incidents
      WHERE tenant_id = current_tenant_id()
        AND id = ANY($1::uuid[])
        AND assignment_group_id = $2::uuid`,
    [incidentIds, assignmentGroupId],
  );
  const allowed = new Set(result.rows.map((row) => String(row.id)));
  return links.filter((link) => link.incident_id != null && allowed.has(link.incident_id));
}

function tallyAlerts(links: AlertLink[]): Map<string, { firing: number; critical: number; warning: number; rows: AlertLink[] }> {
  const byService = new Map<string, { firing: number; critical: number; warning: number; rows: AlertLink[] }>();
  for (const link of links) {
    const current = byService.get(link.service_id) ?? { firing: 0, critical: 0, warning: 0, rows: [] };
    current.firing += 1;
    const band = alertHealthBand(link.severity);
    if (band === 'critical') current.critical += 1;
    if (band === 'warning') current.warning += 1;
    current.rows.push(link);
    byService.set(link.service_id, current);
  }
  return byService;
}

export async function listServiceHealth(
  client: PoolClient,
  filters: ServiceHealthFilters,
): Promise<{ items: ServiceHealthItem[]; breakdown: Record<ServiceHealthState, number> }> {
  const params: unknown[] = [];
  const conditions = ['s.tenant_id = current_tenant_id()', 's.is_active = true'];
  if (filters.search) {
    params.push(`%${filters.search}%`);
    conditions.push(`(s.name ILIKE $${params.length} OR COALESCE(s.description, '') ILIKE $${params.length})`);
  }
  const services = await client.query(
    `SELECT s.id::text AS id, s.name, s.description,
            s.assignment_group_id::text AS assignment_group_id,
            ag.name AS assignment_group_name
       FROM services s
       LEFT JOIN assignment_groups ag ON ag.id = s.assignment_group_id
      WHERE ${conditions.join(' AND ')}
      ORDER BY s.name`,
    params,
  );

  const incidentParams: unknown[] = [];
  const incidentScope = incidentScopeSql(filters, incidentParams);
  const incidents = await client.query(
    `SELECT i.service_id::text AS service_id,
            COUNT(*)::int AS open_incidents,
            COUNT(*) FILTER (WHERE i.priority <= 2)::int AS open_p1_p2,
            COUNT(*) FILTER (WHERE i.sla_breached = true)::int AS sla_breached
       FROM incidents i
      WHERE i.tenant_id = current_tenant_id()
        AND i.service_id IS NOT NULL
        AND i.status::text NOT IN ('resolved', 'closed', 'cancelled')
        ${incidentScope}
      GROUP BY i.service_id`,
    incidentParams,
  );

  const majorParams: unknown[] = [];
  const majorScope = incidentScopeSql(filters, majorParams, 'pi');
  const majorCompanySql = majorScope
    ? `AND EXISTS (
      SELECT 1 FROM incidents pi
       WHERE pi.id = mi.primary_incident_id
         ${majorScope}
    )`
    : '';
  const majors = await client.query(
    `SELECT svc_id::text AS service_id, COUNT(*)::int AS major_incidents
       FROM major_incidents mi
       CROSS JOIN LATERAL unnest(mi.affected_service_ids) AS svc_id
      WHERE mi.tenant_id = current_tenant_id()
        AND mi.status::text NOT IN ('resolved', 'cancelled')
        ${majorCompanySql}
      GROUP BY svc_id`,
    majorParams,
  );

  const alertLinks = await scopeAlertLinks(client, filters.companyId, filters.assignmentGroupId);
  const alertsByService = tallyAlerts(alertLinks);
  const incidentByService = new Map(incidents.rows.map((row) => [String(row.service_id), row]));
  const majorByService = new Map(majors.rows.map((row) => [String(row.service_id), asCount(row.major_incidents)]));

  const scored: ServiceHealthItem[] = services.rows.map((row) => {
    const id = String(row.id);
    const incident = incidentByService.get(id);
    const alerts = alertsByService.get(id);
    const signals = {
      openP1P2: asCount(incident?.open_p1_p2),
      openMajorIncidents: majorByService.get(id) ?? 0,
      slaBreached: asCount(incident?.sla_breached),
      criticalAlerts: alerts?.critical ?? 0,
      warningAlerts: alerts?.warning ?? 0,
    };
    return {
      id,
      name: String(row.name),
      description: row.description == null ? null : String(row.description),
      assignment_group_id: row.assignment_group_id == null ? null : String(row.assignment_group_id),
      assignment_group_name: row.assignment_group_name == null ? null : String(row.assignment_group_name),
      health: scoreServiceHealth(signals),
      open_incidents: asCount(incident?.open_incidents),
      open_p1_p2: signals.openP1P2,
      sla_breached: signals.slaBreached,
      major_incidents: signals.openMajorIncidents,
      firing_alerts: alerts?.firing ?? 0,
      critical_alerts: signals.criticalAlerts,
      warning_alerts: signals.warningAlerts,
    };
  });

  const incidentScoped = Boolean(filters.companyId || filters.assignmentGroupId);
  const visible = incidentScoped
    ? scored.filter((item) => item.open_incidents > 0 || item.firing_alerts > 0 || item.major_incidents > 0)
    : scored;

  const breakdown = { critical: 0, warning: 0, ok: 0 };
  for (const item of visible) breakdown[item.health] += 1;

  const items = visible
    .filter((item) => !filters.severity || filters.severity === 'all' || item.health === filters.severity)
    .sort((a, b) => healthRank(a.health) - healthRank(b.health) || a.name.localeCompare(b.name));

  return { items, breakdown };
}

export async function getServiceHealthDetail(
  client: PoolClient,
  serviceId: string,
  includeAlerts: boolean,
  companyId: string | null = null,
  assignmentGroupId: string | null = null,
): Promise<ServiceHealthDetail | null> {
  const listed = await listServiceHealth(client, {
    search: '',
    severity: 'all',
    assignmentGroupId,
    companyId,
  });
  let header = listed.items.find((item) => item.id === serviceId);
  if (!header) {
    const exists = await client.query(
      `SELECT s.id::text AS id, s.name, s.description,
              s.assignment_group_id::text AS assignment_group_id,
              ag.name AS assignment_group_name
         FROM services s
         LEFT JOIN assignment_groups ag ON ag.id = s.assignment_group_id
        WHERE s.id = $1 AND s.tenant_id = current_tenant_id() AND s.is_active = true`,
      [serviceId],
    );
    if (exists.rows.length === 0) return null;
    const row = exists.rows[0];
    header = {
      id: String(row.id),
      name: String(row.name),
      description: row.description == null ? null : String(row.description),
      assignment_group_id: row.assignment_group_id == null ? null : String(row.assignment_group_id),
      assignment_group_name: row.assignment_group_name == null ? null : String(row.assignment_group_name),
      health: 'ok',
      open_incidents: 0,
      open_p1_p2: 0,
      sla_breached: 0,
      major_incidents: 0,
      firing_alerts: 0,
      critical_alerts: 0,
      warning_alerts: 0,
    };
  }

  const incidentParams: unknown[] = [serviceId];
  const incidentScope = incidentScopeSql({ companyId, assignmentGroupId }, incidentParams);
  const incidents = await client.query(
    `SELECT i.id::text, i.number, i.title, i.status::text AS status, i.priority,
            i.sla_due_at, i.sla_breached, co.name AS company_name
       FROM incidents i
       LEFT JOIN companies co ON co.id = i.company_id
      WHERE i.tenant_id = current_tenant_id()
        AND i.service_id = $1
        AND i.status::text NOT IN ('resolved', 'closed', 'cancelled')
        ${incidentScope}
      ORDER BY i.priority ASC, i.sla_due_at ASC NULLS LAST
      LIMIT 50`,
    incidentParams,
  );

  const changes = await client.query(
    `SELECT c.id::text, c.number, c.title, c.status::text AS status, c.scheduled_start, c.scheduled_end
       FROM changes c
      WHERE c.tenant_id = current_tenant_id()
        AND c.service_id = $1
        AND c.status::text NOT IN ('cancelled', 'rejected', 'closed')
        AND (
          c.status::text IN ('scheduled', 'implementing', 'pending_approval')
          OR (
            c.scheduled_start IS NOT NULL
            AND c.scheduled_start <= now() + interval '7 days'
            AND (c.scheduled_end IS NULL OR c.scheduled_end >= now() - interval '1 hour')
          )
        )
      ORDER BY c.scheduled_start ASC NULLS LAST
      LIMIT 15`,
    [serviceId],
  );

  const links = (await scopeAlertLinks(client, companyId, assignmentGroupId)).filter((link) => link.service_id === serviceId);

  return {
    ...header,
    firing_alerts: links.length,
    incidents: incidents.rows.map((row) => ({
      id: String(row.id),
      number: String(row.number),
      title: String(row.title),
      status: String(row.status),
      priority: Number(row.priority),
      sla_due_at: asIso(row.sla_due_at),
      sla_breached: row.sla_breached === true,
      company_name: row.company_name == null ? null : String(row.company_name),
    })),
    alerts: includeAlerts
      ? links.map((link) => ({
          id: link.alert_id,
          number: link.number,
          title: link.title,
          severity: link.severity,
          configuration_item_id: link.configuration_item_id,
          ci_name: link.ci_name,
          incident_id: link.incident_id,
          incident_number: link.incident_number,
        }))
      : [],
    changes: changes.rows.map((row) => ({
      id: String(row.id),
      number: String(row.number),
      title: String(row.title),
      status: String(row.status),
      scheduled_start: asIso(row.scheduled_start),
      scheduled_end: asIso(row.scheduled_end),
    })),
    alerts_visible: includeAlerts,
  };
}
