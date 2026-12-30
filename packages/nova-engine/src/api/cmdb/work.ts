/* SPDX-License-Identifier: AGPL-3.0-only */
import type { PoolClient } from 'pg';
import type { Request } from 'express';
import { canReadAllIncidents, hasChangeRole } from '../roles';
import { endUserIncidentVisibilityCondition } from '../incidents/sla-helpers';

export type CiWorkIncident = {
  id: string;
  number: string;
  title: string;
  status: string;
  priority: number;
};

export type CiWorkChange = {
  id: string;
  number: string;
  title: string;
  status: string;
};

export type CiWorkOverlay = {
  ci_id: string;
  open_incidents: number;
  open_changes: number;
  open_p1_p2: number;
  implementing_changes: number;
  incidents: CiWorkIncident[];
  changes: CiWorkChange[];
};

function incidentVisibilitySql(req: Request, params: unknown[]): string {
  if (canReadAllIncidents(req)) return '';
  params.push(req.user!.id);
  return `AND ${endUserIncidentVisibilityCondition(`$${params.length}`)}`;
}

export async function listIncidentsByCi(
  client: PoolClient,
  req: Request,
  ciId: string,
  openOnly: boolean,
): Promise<CiWorkIncident[]> {
  const params: unknown[] = [ciId];
  const visibility = incidentVisibilitySql(req, params);
  const openClause = openOnly
    ? `AND i.status::text NOT IN ('resolved', 'closed', 'cancelled')`
    : '';
  const result = await client.query(
    `SELECT DISTINCT i.id, i.number, i.title, i.status::text AS status, i.priority, i.updated_at
       FROM incidents i
       LEFT JOIN incident_affected_cis ac ON ac.incident_id = i.id AND ac.tenant_id = i.tenant_id
      WHERE i.tenant_id = current_tenant_id()
        AND (i.configuration_item_id = $1 OR ac.ci_id = $1)
        ${openClause}
        ${visibility}
      ORDER BY i.updated_at DESC`,
    params,
  );
  return result.rows.map((row) => ({
    id: String(row.id),
    number: String(row.number),
    title: String(row.title),
    status: String(row.status),
    priority: Number(row.priority),
  }));
}

export async function listChangesByCi(
  client: PoolClient,
  req: Request,
  ciId: string,
  openOnly: boolean,
): Promise<CiWorkChange[]> {
  if (!hasChangeRole(req) && !canReadAllIncidents(req)) return [];
  const openClause = openOnly
    ? `AND c.status::text NOT IN ('closed', 'cancelled', 'rejected')`
    : '';
  const result = await client.query(
    `SELECT c.id, c.number, c.title, c.status::text AS status, c.updated_at
       FROM changes c
       JOIN change_cis cc ON cc.change_id = c.id AND cc.tenant_id = c.tenant_id
      WHERE c.tenant_id = current_tenant_id()
        AND cc.ci_id = $1
        ${openClause}
      ORDER BY c.updated_at DESC`,
    [ciId],
  );
  return result.rows.map((row) => ({
    id: String(row.id),
    number: String(row.number),
    title: String(row.title),
    status: String(row.status),
  }));
}

export async function loadWorkOverlay(
  client: PoolClient,
  req: Request,
  ciIds: string[],
): Promise<CiWorkOverlay[]> {
  const params: unknown[] = [ciIds];
  const visibility = incidentVisibilitySql(req, params);
  const incidents = await client.query(
    `SELECT matched.ci_id, i.id, i.number, i.title, i.status::text AS status, i.priority
       FROM incidents i
       JOIN LATERAL (
         SELECT i.configuration_item_id AS ci_id
          WHERE i.configuration_item_id = ANY($1::uuid[])
         UNION
         SELECT ac.ci_id
           FROM incident_affected_cis ac
          WHERE ac.incident_id = i.id
            AND ac.tenant_id = i.tenant_id
            AND ac.ci_id = ANY($1::uuid[])
       ) matched ON true
      WHERE i.tenant_id = current_tenant_id()
        AND i.status::text NOT IN ('resolved', 'closed', 'cancelled')
        ${visibility}`,
    params,
  );

  const changes = hasChangeRole(req) || canReadAllIncidents(req)
    ? await client.query(
      `SELECT cc.ci_id, c.id, c.number, c.title, c.status::text AS status
         FROM changes c
         JOIN change_cis cc ON cc.change_id = c.id AND cc.tenant_id = c.tenant_id
        WHERE c.tenant_id = current_tenant_id()
          AND cc.ci_id = ANY($1::uuid[])
          AND c.status::text NOT IN ('closed', 'cancelled', 'rejected')`,
      [ciIds],
    )
    : { rows: [] as Array<Record<string, unknown>> };

  const byCi = new Map<string, CiWorkOverlay>();
  for (const ciId of ciIds) {
    byCi.set(ciId, {
      ci_id: ciId,
      open_incidents: 0,
      open_changes: 0,
      open_p1_p2: 0,
      implementing_changes: 0,
      incidents: [],
      changes: [],
    });
  }

  const seenIncidents = new Set<string>();
  for (const row of incidents.rows) {
    const ciId = String(row.ci_id);
    const overlay = byCi.get(ciId);
    if (!overlay) continue;
    const key = `${ciId}:${row.id}`;
    if (seenIncidents.has(key)) continue;
    seenIncidents.add(key);
    overlay.incidents.push({
      id: String(row.id),
      number: String(row.number),
      title: String(row.title),
      status: String(row.status),
      priority: Number(row.priority),
    });
    overlay.open_incidents += 1;
    if (Number(row.priority) <= 2) overlay.open_p1_p2 += 1;
  }

  const seenChanges = new Set<string>();
  for (const row of changes.rows) {
    const ciId = String(row.ci_id);
    const overlay = byCi.get(ciId);
    if (!overlay) continue;
    const key = `${ciId}:${row.id}`;
    if (seenChanges.has(key)) continue;
    seenChanges.add(key);
    overlay.changes.push({
      id: String(row.id),
      number: String(row.number),
      title: String(row.title),
      status: String(row.status),
    });
    overlay.open_changes += 1;
    if (String(row.status) === 'implementing') overlay.implementing_changes += 1;
  }

  for (const overlay of byCi.values()) {
    overlay.incidents = overlay.incidents.slice(0, 8);
    overlay.changes = overlay.changes.slice(0, 8);
  }

  return [...byCi.values()];
}
