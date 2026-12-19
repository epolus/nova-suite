/* SPDX-License-Identifier: AGPL-3.0-only */
import type { PoolClient } from 'pg';

const OPEN_ACCEPTED_MI = `mi.status::text NOT IN ('pending_acceptance', 'cancelled', 'resolved', 'closed')`;

export async function incidentLockedByAcceptedMajorIncident(
  client: Pick<PoolClient, 'query'>,
  incidentId: string,
): Promise<boolean> {
  const result = await client.query(
    `SELECT 1
       FROM major_incidents mi
      WHERE ${OPEN_ACCEPTED_MI}
        AND (
          mi.primary_incident_id = $1
          OR EXISTS (
            SELECT 1 FROM major_incident_related_incidents r
             WHERE r.major_incident_id = mi.id AND r.incident_id = $1
          )
        )
      LIMIT 1`,
    [incidentId],
  );
  return result.rows.length > 0;
}
