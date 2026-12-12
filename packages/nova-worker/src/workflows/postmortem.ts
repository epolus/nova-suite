/* SPDX-License-Identifier: AGPL-3.0-only */
import { continueAsNew, defineSignal, proxyActivities, setHandler, condition, workflowInfo } from '@temporalio/workflow';

import type * as activities from '../activities';

const { postmortemGetStatus, postmortemLogReminder, postmortemRecordWorkflowId } = proxyActivities<typeof activities>({
  startToCloseTimeout: '60 seconds',
  retry: { maximumAttempts: 5, initialInterval: '2 seconds' },
});

export type PostmortemWorkflowInput = {
  tenantId: string;
  postmortemId: string;
};

/** API can signal when postmortem is published to end reminders early. */
export const postmortemPublishedSignal = defineSignal('postmortemPublished');

const MAX_ITERATIONS_BEFORE_CONTINUE_AS_NEW = 30;

/**
 * Reminds until postmortem is published (daily check).
 */
export async function postmortemWorkflow(input: PostmortemWorkflowInput): Promise<void> {
  let published = false;
  setHandler(postmortemPublishedSignal, () => {
    published = true;
  });

  await postmortemRecordWorkflowId(input.tenantId, input.postmortemId, workflowInfo().workflowId);

  let iterations = 0;
  while (!published) {
    const s = await postmortemGetStatus(input.tenantId, input.postmortemId);
    // Stop cleanly if published or if the postmortem record was deleted ('unknown').
    if (s.status === 'published' || s.status === 'unknown') return;
    const due = s.dueAt ? new Date(s.dueAt).getTime() : null;
    const now = Date.now();
    if (due && now > due) {
      await postmortemLogReminder(input.tenantId, input.postmortemId, 'overdue');
    } else if (due && due - now < 24 * 60 * 60 * 1000) {
      await postmortemLogReminder(input.tenantId, input.postmortemId, 'due_soon');
    }
    const signaled = await condition(() => published, '24 hours');
    if (published || signaled) return;
    const again = await postmortemGetStatus(input.tenantId, input.postmortemId);
    if (again.status === 'published' || again.status === 'unknown') return;

    iterations += 1;
    if (iterations >= MAX_ITERATIONS_BEFORE_CONTINUE_AS_NEW || workflowInfo().continueAsNewSuggested) {
      await continueAsNew<typeof postmortemWorkflow>(input);
    }
  }
}
