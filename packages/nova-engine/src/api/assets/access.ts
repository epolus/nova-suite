/* SPDX-License-Identifier: AGPL-3.0-only */
import type { Request } from 'express';
import type { PoolClient } from 'pg';
import { AppError, Forbidden, NotFound } from '../../middleware/errorHandler';
import { hasAnyRole, hasConfigurationRole } from '../roles';

export function canReadAllAssets(req: Request): boolean {
  return hasAnyRole(req, [
    'admin',
    'fulfiller',
    'configuration_manager',
    'change_manager',
    'problem',
    'problem_manager',
  ]);
}

export async function assertLinkedCiReadable(
  client: PoolClient,
  req: Request,
  ciId: string,
): Promise<void> {
  const result = await client.query(
    'SELECT managed_by, assigned_to FROM configuration_items WHERE id = $1',
    [ciId],
  );
  if (result.rows.length === 0) throw NotFound('Configuration item not found');
  if (canReadAllAssets(req) || hasConfigurationRole(req)) return;
  const ci = result.rows[0] as { managed_by: string | null; assigned_to: string | null };
  if (ci.managed_by !== req.user!.id && ci.assigned_to !== req.user!.id) {
    throw Forbidden('Insufficient permissions');
  }
}

export async function assertAssetReadable(
  client: PoolClient,
  req: Request,
  assetId: string,
): Promise<void> {
  const result = await client.query(
    `SELECT a.owner_user_id, a.linked_ci_id, ci.managed_by, ci.assigned_to
     FROM assets a
     LEFT JOIN configuration_items ci ON ci.id = a.linked_ci_id
     WHERE a.tenant_id = current_tenant_id() AND a.id = $1`,
    [assetId],
  );
  if (result.rows.length === 0) throw NotFound('Asset not found');
  if (canReadAllAssets(req)) return;
  const row = result.rows[0] as {
    owner_user_id: string | null;
    linked_ci_id: string | null;
    managed_by: string | null;
    assigned_to: string | null;
  };
  const userId = req.user!.id;
  if (
    row.owner_user_id === userId
    || row.managed_by === userId
    || row.assigned_to === userId
  ) {
    return;
  }
  throw new AppError(403, 'Insufficient permissions');
}
