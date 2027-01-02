/* SPDX-License-Identifier: AGPL-3.0-only */
import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import { z } from 'zod';
import { uuidSchema } from '../../domain/schemas';
import { jsonBody, registerOp } from '../helpers';

const entityTypeParam = z.object({
  entityType: z.enum(['incident', 'change', 'asset', 'problem', 'request', 'release', 'configuration_item']),
});

const valuesParams = z.object({
  entityType: z.enum(['incident', 'change', 'asset', 'problem', 'request', 'release', 'configuration_item']),
  entityId: uuidSchema,
});

export function registerCustomFieldPaths(registry: OpenAPIRegistry): void {
  registerOp(registry, 'get', '/custom-fields/{entityType}', 'Custom fields', 'List custom field definitions for an entity type', {
    200: { description: 'Definitions' },
  }, {
    params: entityTypeParam,
    query: z.object({ include_inactive: z.string().optional() }).loose(),
  });

  registerOp(
    registry,
    'get',
    '/custom-fields/{entityType}/{entityId}/values',
    'Custom fields',
    'Get custom field values for a record',
    { 200: { description: 'Values' } },
    { params: valuesParams },
  );

  registerOp(
    registry,
    'put',
    '/custom-fields/{entityType}/{entityId}/values',
    'Custom fields',
    'Save custom field values for a record',
    { 200: { description: 'Values saved' } },
    {
      params: valuesParams,
      ...jsonBody(z.object({ custom_fields: z.record(z.string(), z.unknown()) })),
    },
  );
}
