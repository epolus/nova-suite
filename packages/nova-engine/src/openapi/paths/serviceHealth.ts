/* SPDX-License-Identifier: AGPL-3.0-only */
import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import { z } from 'zod';
import { uuidSchema } from '../../domain/schemas';
import { registerOp, uuidParam } from '../helpers';

const listQuerySchema = z.object({
  search: z.string().optional(),
  severity: z.enum(['all', 'critical', 'warning', 'ok']).optional(),
  assignment_group_id: uuidSchema.optional(),
  company_id: uuidSchema.optional(),
});

const itemSchema = z.object({
  id: uuidSchema,
  name: z.string(),
  description: z.string().nullable(),
  assignment_group_id: uuidSchema.nullable(),
  assignment_group_name: z.string().nullable(),
  health: z.enum(['critical', 'warning', 'ok']),
  open_incidents: z.number(),
  open_p1_p2: z.number(),
  sla_breached: z.number(),
  major_incidents: z.number(),
  firing_alerts: z.number(),
  critical_alerts: z.number(),
  warning_alerts: z.number(),
});

export function registerServiceHealthPaths(registry: OpenAPIRegistry): void {
  registerOp(registry, 'get', '/service-health', 'Service health', 'Catalog service health rollup', {
    200: {
      description: 'Active services scored from incidents, major incidents, SLA, and firing alerts',
      content: {
        'application/json': {
          schema: z.object({
            items: z.array(itemSchema),
            breakdown: z.object({
              critical: z.number(),
              warning: z.number(),
              ok: z.number(),
            }),
          }),
        },
      },
    },
  }, { query: listQuerySchema });

  registerOp(registry, 'get', '/service-health/{id}', 'Service health', 'Service health drill-in', {
    200: { description: 'Service health with related incidents, alerts, and changes' },
    404: { description: 'Service not found' },
  }, { params: uuidParam, query: z.object({ company_id: uuidSchema.optional(), assignment_group_id: uuidSchema.optional() }) });
}
