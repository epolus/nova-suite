/* SPDX-License-Identifier: AGPL-3.0-only */
import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import { z } from 'zod';
import { createReleaseSchema, updateReleaseSchema, uuidSchema } from '../../domain/schemas';
import { jsonBody, registerOp, uuidParam } from '../helpers';

const releaseChangeParams = z.object({ id: uuidSchema, changeId: uuidSchema });
const releaseCiParams = z.object({ id: uuidSchema, ciId: uuidSchema });
const releaseEnvParams = z.object({ id: uuidSchema, envId: uuidSchema });

export function registerReleasePaths(registry: OpenAPIRegistry): void {
  registerOp(registry, 'get', '/releases', 'Releases', 'List releases', {
    200: { description: 'Release list' },
  }, { query: z.object({
    owner_me: z.enum(['true', 'false']).optional(),
    open: z.enum(['true', 'false']).optional(),
    status: z.string().optional(),
    search: z.string().optional(),
    page: z.coerce.number().int().optional(),
    limit: z.coerce.number().int().optional(),
    sort_by: z.string().optional(),
    sort_dir: z.string().optional(),
  }).partial().loose() });

  registerOp(registry, 'post', '/releases', 'Releases', 'Create a release', {
    201: { description: 'Release created' },
  }, jsonBody(createReleaseSchema));

  registerOp(registry, 'get', '/releases/{id}', 'Releases', 'Get release details', {
    200: { description: 'Release details' },
    404: { description: 'Not found' },
  }, { params: uuidParam });

  registerOp(registry, 'patch', '/releases/{id}', 'Releases', 'Update a release', {
    200: { description: 'Release updated' },
    404: { description: 'Not found' },
  }, { params: uuidParam, ...jsonBody(updateReleaseSchema) });

  registerOp(registry, 'post', '/releases/{id}/changes', 'Releases', 'Link a change to a release', {
    201: { description: 'Change linked' },
  }, { params: uuidParam, ...jsonBody(z.object({ change_id: uuidSchema })) });

  registerOp(registry, 'delete', '/releases/{id}/changes/{changeId}', 'Releases', 'Unlink a change from a release', {
    200: { description: 'Change unlinked' },
  }, { params: releaseChangeParams });

  registerOp(registry, 'post', '/releases/{id}/cis', 'Releases', 'Link a configuration item to a release', {
    201: { description: 'Configuration item linked' },
  }, { params: uuidParam, ...jsonBody(z.object({ ci_id: uuidSchema })) });

  registerOp(registry, 'delete', '/releases/{id}/cis/{ciId}', 'Releases', 'Unlink a configuration item from a release', {
    200: { description: 'Configuration item unlinked' },
  }, { params: releaseCiParams });

  registerOp(registry, 'post', '/releases/{id}/environments', 'Releases', 'Add a release environment', {
    201: { description: 'Environment added' },
  }, { params: uuidParam, ...jsonBody(z.object({
    name: z.string().min(1).max(120),
    status: z.enum(['planned', 'in_progress', 'deployed', 'failed', 'rolled_back']).optional(),
    deployed_at: z.string().max(64).nullable().optional(),
    notes: z.string().max(5000).nullable().optional(),
    sort_order: z.number().int().optional(),
  })) });

  registerOp(registry, 'patch', '/releases/{id}/environments/{envId}', 'Releases', 'Update a release environment', {
    200: { description: 'Environment updated' },
  }, { params: releaseEnvParams, ...jsonBody(z.object({
    name: z.string().min(1).max(120).optional(),
    status: z.enum(['planned', 'in_progress', 'deployed', 'failed', 'rolled_back']).optional(),
    deployed_at: z.string().max(64).nullable().optional(),
    notes: z.string().max(5000).nullable().optional(),
    sort_order: z.number().int().optional(),
  })) });

  registerOp(registry, 'delete', '/releases/{id}/environments/{envId}', 'Releases', 'Remove a release environment', {
    200: { description: 'Environment removed' },
  }, { params: releaseEnvParams });
}
