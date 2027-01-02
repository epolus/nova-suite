/* SPDX-License-Identifier: AGPL-3.0-only */
import type { PoolClient } from 'pg';
import { db } from '../../data/db';
import { AppError } from '../../middleware/errorHandler';
import {
  compileChartQuery,
  compileKpiQuery,
  compileTableQuery,
  type ReportComponentConfig,
} from './queryCompiler';

export const QUERY_STATEMENT_TIMEOUT_MS = 15000;

export async function runComponentOnClient(
  client: PoolClient,
  component: ReportComponentConfig,
): Promise<Record<string, unknown>> {
  return db.withTransaction(client, async (tx) => {
    await tx.query(`SET LOCAL statement_timeout = '${QUERY_STATEMENT_TIMEOUT_MS}ms'`);

    if (component.type === 'table') {
      const compiled = compileTableQuery(component, 500);
      const rows = await tx.query(compiled.text, compiled.values);
      return {
        type: 'table',
        dataset: component.dataset,
        row_count: rows.rows.length,
        rows: (rows.rows as Record<string, unknown>[]).map((row) => {
          const projected: Record<string, unknown> = { _row_id: row._row_id };
          compiled.columns.forEach((name, index) => {
            projected[name] = row[`c${index}`];
          });
          return projected;
        }),
      };
    }

    if (component.type === 'bar_chart' || component.type === 'pie_chart') {
      const compiled = compileChartQuery(component, 24);
      const rows = await tx.query<{ raw_label: string | number | boolean | null; label: string; value: string | null }>(
        compiled.text,
        compiled.values,
      );
      return {
        type: component.type,
        dataset: component.dataset,
        group_by: component.group_by,
        metric: component.metric,
        points: rows.rows.map((row) => ({
          raw_label: row.raw_label,
          label: row.label,
          value: row.value === null ? 0 : Number(row.value),
        })),
      };
    }

    if (component.type !== 'kpi') {
      throw new AppError(400, `Unsupported component type "${String((component as { type?: unknown }).type || '')}"`);
    }
    const compiled = compileKpiQuery(component);
    const valueResult = await tx.query<{ value: string | null }>(compiled.text, compiled.values);
    return {
      type: 'kpi',
      dataset: component.dataset,
      metric: component.metric,
      value: valueResult.rows[0]?.value === null || valueResult.rows[0]?.value === undefined
        ? null
        : Number(valueResult.rows[0].value),
    };
  }, { readOnly: true });
}
