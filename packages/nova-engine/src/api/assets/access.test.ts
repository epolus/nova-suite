/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it, vi } from 'vitest';
import type { Request } from 'express';
import type { PoolClient } from 'pg';
import { AppError } from '../../middleware/errorHandler';
import { assertAssetReadable, assertLinkedCiReadable, canReadAllAssets } from './access';

function reqWith(roles: string[], userId = 'user-1'): Request {
  return { user: { id: userId, roles } } as unknown as Request;
}

function clientWith(rows: unknown[]): PoolClient {
  return {
    query: vi.fn().mockResolvedValue({ rows }),
  } as unknown as PoolClient;
}

describe('asset access', () => {
  it('lets fulfillers read the full asset inventory', () => {
    expect(canReadAllAssets(reqWith(['fulfiller']))).toBe(true);
    expect(canReadAllAssets(reqWith(['user']))).toBe(false);
  });

  it('lets an ESS user read a CI assigned to them', async () => {
    await expect(
      assertLinkedCiReadable(
        clientWith([{ managed_by: 'user-1', assigned_to: 'user-1' }]),
        reqWith(['user']),
        'ci-1',
      ),
    ).resolves.toBeUndefined();
  });

  it('blocks an ESS user from another user\'s CI', async () => {
    await expect(
      assertLinkedCiReadable(
        clientWith([{ managed_by: 'other', assigned_to: 'other' }]),
        reqWith(['user']),
        'ci-1',
      ),
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('lets an ESS user read an asset they own', async () => {
    await expect(
      assertAssetReadable(
        clientWith([{
          owner_user_id: 'user-1',
          linked_ci_id: null,
          managed_by: null,
          assigned_to: null,
        }]),
        reqWith(['user']),
        'asset-1',
      ),
    ).resolves.toBeUndefined();
  });

  it('hides unrelated assets from ESS users', async () => {
    await expect(
      assertAssetReadable(
        clientWith([{
          owner_user_id: 'other',
          linked_ci_id: 'ci-2',
          managed_by: 'other',
          assigned_to: 'other',
        }]),
        reqWith(['user']),
        'asset-1',
      ),
    ).rejects.toBeInstanceOf(AppError);
  });
});
