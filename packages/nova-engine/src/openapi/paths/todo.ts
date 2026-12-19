/* SPDX-License-Identifier: AGPL-3.0-only */
import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import { z } from 'zod';
import { registerOp } from '../helpers';

const todoSummaryQuery = z.object({
  scope: z.enum(['me', 'group']).optional(),
});

const todoSummarySchema = z.object({
  incidents: z.number().int(),
  request_tasks: z.number().int(),
  changes: z.number().int(),
  change_tasks: z.number().int(),
  approvals: z.number().int(),
  problems: z.number().int(),
  problem_tasks: z.number().int(),
  major_incidents: z.number().int(),
  improvements: z.number().int(),
  releases: z.number().int(),
  total: z.number().int(),
});

export function registerTodoPaths(registry: OpenAPIRegistry): void {
  registerOp(registry, 'get', '/todo/summary', 'Todo', 'Open-item counts for My Todo or My Groups', {
    200: {
      description: 'Queue counts matching each tab default filter',
      content: { 'application/json': { schema: todoSummarySchema } },
    },
  }, { query: todoSummaryQuery }, {
    description:
      'scope=me counts work assigned to, owned by, or waiting on the current user. '
      + 'scope=group counts work sitting in the caller assignment groups.',
  });
}
