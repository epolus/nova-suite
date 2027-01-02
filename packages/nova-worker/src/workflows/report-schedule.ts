/* SPDX-License-Identifier: AGPL-3.0-only */
import { proxyActivities } from '@temporalio/workflow';
import type * as activities from '../activities';

const { runScheduledReport } = proxyActivities<typeof activities>({
  startToCloseTimeout: '5 minutes',
  retry: { maximumAttempts: 2, initialInterval: '15 seconds' },
});

export interface ReportScheduleInput {
  reportDefinitionId: string;
  tenantId: string;
}

export async function reportSchedule(input: ReportScheduleInput): Promise<void> {
  await runScheduledReport(input.reportDefinitionId, input.tenantId);
}
