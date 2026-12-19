/* SPDX-License-Identifier: AGPL-3.0-only */

export type ProblemImpact = 'low' | 'medium' | 'high';
export type ProblemUrgency = 'low' | 'medium' | 'high';
export type ProblemPriority = 'low' | 'medium' | 'high' | 'critical';

/** Map the incident priority matrix (1–5) onto the problem priority labels. */
export function problemPriorityFromMatrix(matrixPriority: number): ProblemPriority {
  if (matrixPriority <= 1) return 'critical';
  if (matrixPriority === 2) return 'high';
  if (matrixPriority === 3) return 'medium';
  return 'low';
}

export async function resolveProblemPriority(
  client: { query: (sql: string, params?: unknown[]) => Promise<{ rows: Array<{ priority?: number | string | null }> }> },
  impact: string,
  urgency: string,
): Promise<ProblemPriority> {
  const result = await client.query(
    `SELECT calculate_priority($1, $2) AS priority`,
    [impact, urgency],
  );
  const raw = Number(result.rows[0]?.priority);
  if (!Number.isFinite(raw)) return 'medium';
  return problemPriorityFromMatrix(raw);
}
