/* SPDX-License-Identifier: AGPL-3.0-only */
import { proxyActivities } from '@temporalio/workflow';
import type * as activities from '../activities';

const { scanRequestSlaForAllTenants } = proxyActivities<typeof activities>({
  startToCloseTimeout: '10 minutes',
  heartbeatTimeout: '2 minutes',
  retry: { maximumAttempts: 3, initialInterval: '10 seconds' },
});

export async function requestSlaScan(): Promise<{
  tenants: number;
  requestWarnings: number;
  requestBreaches: number;
  taskWarnings: number;
  taskBreaches: number;
}> {
  return scanRequestSlaForAllTenants();
}
