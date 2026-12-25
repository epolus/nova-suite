/* SPDX-License-Identifier: AGPL-3.0-only */
import { proxyActivities } from '@temporalio/workflow';
import type * as activities from '../activities';

const { scanIncidentOpsForAllTenants } = proxyActivities<typeof activities>({
  startToCloseTimeout: '10 minutes',
  heartbeatTimeout: '2 minutes',
  retry: { maximumAttempts: 3, initialInterval: '10 seconds' },
});

export async function incidentOpsScan(): Promise<{
  tenants: number;
  inactivity: number;
  strikes: number;
  ola: number;
}> {
  return scanIncidentOpsForAllTenants();
}
