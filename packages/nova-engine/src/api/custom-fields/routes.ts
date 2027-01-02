/* SPDX-License-Identifier: AGPL-3.0-only */
import { Router, Request, Response, NextFunction } from 'express';
import type { PoolClient } from 'pg';
import { authenticate, getRequestClient, releaseTenantClient, setTenantRLS } from '../../middleware/auth';
import { AppError, NotFound } from '../../middleware/errorHandler';
import { assertAssetReadable } from '../assets/access';
import {
  canManageConfigurationItems,
  canWriteIncidents,
  hasChangeRole,
  hasProblemRole,
  isAdminRole,
  isFulfillerRole,
} from '../roles';
import {
  isCustomFieldEntityType,
  listFieldDefinitions,
  listFieldOptions,
  loadCustomFieldsMap,
  upsertCustomFields,
  type CustomFieldEntityType,
} from '../../domain/custom-fields';

const router = Router();
router.use(authenticate, setTenantRLS, releaseTenantClient);

const ENTITY_TYPE_ERROR = 'entityType must be one of: incident, change, asset, problem, request, release, configuration_item';

async function assertParentReadable(
  client: PoolClient,
  req: Request,
  entityType: CustomFieldEntityType,
  entityId: string,
): Promise<Record<string, unknown>> {
  if (entityType === 'asset') {
    await assertAssetReadable(client, req, entityId);
    return {};
  }
  if (entityType === 'incident') {
    const parent = await client.query('SELECT id FROM incidents WHERE id = $1', [entityId]);
    if (parent.rows.length === 0) throw NotFound('Incident not found');
    return parent.rows[0];
  }
  if (entityType === 'change') {
    const parent = await client.query('SELECT id FROM changes WHERE id = $1', [entityId]);
    if (parent.rows.length === 0) throw NotFound('Change not found');
    return parent.rows[0];
  }
  if (entityType === 'problem') {
    const parent = await client.query(
      'SELECT id, reported_by, assigned_to FROM problems WHERE id = $1',
      [entityId],
    );
    if (parent.rows.length === 0) throw NotFound('Problem not found');
    return parent.rows[0];
  }
  if (entityType === 'request') {
    const parent = await client.query(
      'SELECT id, requester_id, requested_for FROM requests WHERE id = $1',
      [entityId],
    );
    if (parent.rows.length === 0) throw NotFound('Request not found');
    const row = parent.rows[0] as { requester_id: string; requested_for: string | null };
    if (
      !isFulfillerRole(req)
      && row.requester_id !== req.user!.id
      && row.requested_for !== req.user!.id
    ) {
      throw NotFound('Request not found');
    }
    return parent.rows[0];
  }
  if (entityType === 'release') {
    const parent = await client.query('SELECT id FROM releases WHERE id = $1', [entityId]);
    if (parent.rows.length === 0) throw NotFound('Release not found');
    return parent.rows[0];
  }
  const parent = await client.query(
    'SELECT id, managed_by, assigned_to FROM configuration_items WHERE id = $1',
    [entityId],
  );
  if (parent.rows.length === 0) throw NotFound('Configuration item not found');
  return parent.rows[0];
}

function assertParentWritable(
  req: Request,
  entityType: CustomFieldEntityType,
  parent: Record<string, unknown>,
): void {
  if (entityType === 'incident') {
    if (!canWriteIncidents(req)) throw new AppError(403, 'Insufficient permissions');
    return;
  }
  if (entityType === 'change') {
    if (!hasChangeRole(req)) throw new AppError(403, 'Insufficient permissions');
    return;
  }
  if (entityType === 'asset') {
    if (!isAdminRole(req) && !isFulfillerRole(req) && !canManageConfigurationItems(req)) {
      throw new AppError(403, 'Insufficient permissions');
    }
    return;
  }
  if (entityType === 'problem') {
    if (!hasProblemRole(req) && !isFulfillerRole(req)) throw new AppError(403, 'Insufficient permissions');
    return;
  }
  if (entityType === 'request') {
    const userId = req.user!.id;
    if (
      !isFulfillerRole(req)
      && parent.requester_id !== userId
      && parent.requested_for !== userId
    ) {
      throw new AppError(403, 'Insufficient permissions');
    }
    return;
  }
  if (entityType === 'release') {
    if (!isAdminRole(req) && !hasChangeRole(req)) throw new AppError(403, 'Insufficient permissions');
    return;
  }
  if (!canManageConfigurationItems(req)) throw new AppError(403, 'Insufficient permissions');
}

/** Active definitions (+ options) for form rendering. */
router.get('/:entityType', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const entityType = String(req.params.entityType);
    if (!isCustomFieldEntityType(entityType)) {
      throw new AppError(400, ENTITY_TYPE_ERROR);
    }
    const client = getRequestClient(req);
    const includeInactive = String((req.query as Record<string, unknown>).include_inactive ?? '') === 'true';
    const definitions = await listFieldDefinitions(client, entityType, {
      activeOnly: !includeInactive,
    });
    const options = await listFieldOptions(client, definitions.map((d) => d.id), {
      activeOnly: !includeInactive,
    });
    const optionsByField = new Map<string, typeof options>();
    for (const opt of options) {
      const list = optionsByField.get(opt.field_id) ?? [];
      list.push(opt);
      optionsByField.set(opt.field_id, list);
    }
    res.json({
      definitions: definitions.map((d) => ({
        ...d,
        options: (optionsByField.get(d.id) ?? []).map((o) => ({
          id: o.id,
          value: o.value,
          label: o.label,
          sort_order: o.sort_order,
          is_active: o.is_active,
        })),
      })),
    });
  } catch (err) {
    next(err);
  }
});

/** Values for one entity. */
router.get('/:entityType/:entityId/values', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const entityType = String(req.params.entityType);
    const entityId = String(req.params.entityId);
    if (!isCustomFieldEntityType(entityType)) {
      throw new AppError(400, ENTITY_TYPE_ERROR);
    }
    const client = getRequestClient(req);
    await assertParentReadable(client, req, entityType, entityId);
    const custom_fields = await loadCustomFieldsMap(client, entityType, entityId);
    res.json({ custom_fields });
  } catch (err) {
    next(err);
  }
});

/** Save values for one entity. */
router.put('/:entityType/:entityId/values', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const entityType = String(req.params.entityType);
    const entityId = String(req.params.entityId);
    if (!isCustomFieldEntityType(entityType)) {
      throw new AppError(400, ENTITY_TYPE_ERROR);
    }
    const values = req.body?.custom_fields;
    if (!values || typeof values !== 'object' || Array.isArray(values)) {
      throw new AppError(400, 'custom_fields must be an object');
    }
    const client = getRequestClient(req);
    const parent = await assertParentReadable(client, req, entityType, entityId);
    assertParentWritable(req, entityType, parent);
    await upsertCustomFields(client, entityType, entityId, values as Record<string, unknown>, 'update');
    const custom_fields = await loadCustomFieldsMap(client, entityType, entityId);
    res.json({ custom_fields });
  } catch (err) {
    next(err);
  }
});

export default router;
