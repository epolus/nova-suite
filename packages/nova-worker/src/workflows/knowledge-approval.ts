/* SPDX-License-Identifier: AGPL-3.0-only */
import { condition, defineSignal, proxyActivities, setHandler } from '@temporalio/workflow';
import type * as activities from '../activities';

const {
  getKnowledgeApprovalDecisions,
  setKnowledgeArticleStatus,
} = proxyActivities<typeof activities>({
  startToCloseTimeout: '30 seconds',
  retry: { maximumAttempts: 3, initialInterval: '2 seconds' },
});

export interface KnowledgeApprovalInput {
  articleId: string;
  tenantId: string;
  steps: { step_order: number; assignment_group_id: string }[];
}

export interface KnowledgeApprovalDecisionSignal {
  stepOrder: number;
  decision: 'approved' | 'rejected';
}

export const kbApprovalDecisionSignal = defineSignal<[KnowledgeApprovalDecisionSignal]>('kbApprovalDecision');

const APPROVAL_TIMEOUT_MS = 30 * 24 * 60 * 60 * 1000;
const DECISION_POLL_MS = 10_000;

export async function knowledgeApproval(input: KnowledgeApprovalInput): Promise<string> {
  const decisions = new Map<number, 'approved' | 'rejected'>();
  setHandler(kbApprovalDecisionSignal, (payload) => {
    if (!payload?.stepOrder || !payload?.decision) return;
    decisions.set(payload.stepOrder, payload.decision);
  });

  const sortedSteps = [...input.steps].sort((a, b) => a.step_order - b.step_order);
  if (sortedSteps.length === 0) {
    await setKnowledgeArticleStatus(input.articleId, input.tenantId, 'published', 'No approval steps configured');
    return 'published_no_steps';
  }

  await setKnowledgeArticleStatus(input.articleId, input.tenantId, 'review');

  const syncDecisions = async () => {
    const rows = await getKnowledgeApprovalDecisions(input.articleId, input.tenantId);
    for (const row of rows) decisions.set(row.step_order, row.status);
  };

  for (const step of sortedSteps) {
    const deadline = Date.now() + APPROVAL_TIMEOUT_MS;
    await syncDecisions();
    while (!decisions.has(step.step_order)) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        await setKnowledgeArticleStatus(
          input.articleId,
          input.tenantId,
          'draft',
          `Approval timed out at step ${step.step_order} after 30 days`,
        );
        return `timed_out_step_${step.step_order}`;
      }
      await condition(() => decisions.has(step.step_order), Math.min(DECISION_POLL_MS, remaining));
      if (!decisions.has(step.step_order)) await syncDecisions();
    }
    const decision = decisions.get(step.step_order);
    if (decision !== 'approved') {
      await setKnowledgeArticleStatus(input.articleId, input.tenantId, 'draft', `Rejected at step ${step.step_order}`);
      return `rejected_step_${step.step_order}`;
    }
  }

  await setKnowledgeArticleStatus(input.articleId, input.tenantId, 'published', 'Approved by workflow');
  return 'published';
}
