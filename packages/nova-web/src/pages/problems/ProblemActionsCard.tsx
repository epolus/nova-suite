/* SPDX-License-Identifier: AGPL-3.0-only */
import { useState } from 'react';
import { useTranslations } from 'use-intl';
import { problems as problemsApi } from '@/api/client';
import type { Problem, ProblemLifecycleAction } from '@/api/client';
import Card from '@/components/Card';
import { Button } from '@/components/ui/button';
import { allowedProblemActions } from './problemLifecycle';

export function ProblemActionsCard({
  problem,
  onDone,
  onError,
}: {
  problem: Problem;
  onDone: () => Promise<void> | void;
  onError: (message: string) => void;
}) {
  const tProblems = useTranslations('pages.problems');
  const tActions = useTranslations('common.actions');
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<ProblemLifecycleAction | null>(null);
  const [resolutionNotes, setResolutionNotes] = useState(problem.resolution_notes || '');
  const [riskReason, setRiskReason] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [duplicateQuery, setDuplicateQuery] = useState('');
  const [duplicateResults, setDuplicateResults] = useState<Problem[]>([]);
  const [duplicateOfId, setDuplicateOfId] = useState('');

  const actions = allowedProblemActions(problem.status);

  const run = async (action: ProblemLifecycleAction, extra: Record<string, string> = {}) => {
    setBusy(true);
    onError('');
    try {
      await problemsApi.lifecycle(problem.id, { action, ...extra });
      setPending(null);
      await onDone();
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : tProblems('lifecycleFailed'));
    } finally {
      setBusy(false);
    }
  };

  const start = (action: ProblemLifecycleAction) => {
    if (action === 'resolve' || action === 'complete' || action === 'cancel' || action === 'accept_risk' || action === 'duplicate') {
      setPending(action);
      return;
    }
    void run(action);
  };

  const searchDuplicates = async (query: string) => {
    setDuplicateQuery(query);
    if (!query.trim()) {
      setDuplicateResults([]);
      return;
    }
    const result = await problemsApi.list({ search: query.trim() }, 1, 8);
    setDuplicateResults(result.problems.filter((row) => row.id !== problem.id));
  };

  if (actions.length === 0) return null;

  return (
    <Card>
      <h3 className="font-semibold text-gray-900 mb-3">{tProblems('lifecycle')}</h3>
      <div className="flex flex-wrap gap-2">
        {actions.map((action) => (
          <Button key={action} size="sm" variant="outline" disabled={busy} onClick={() => start(action)}>
            {tProblems(`actions.${action}` as 'actions.confirm')}
          </Button>
        ))}
      </div>
      {pending && (
        <div className="mt-4 space-y-3">
          {(pending === 'resolve' || pending === 'complete') && (
            <textarea
              value={resolutionNotes}
              onChange={(e) => setResolutionNotes(e.target.value)}
              rows={3}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
              placeholder={tProblems('howProblemResolved')}
            />
          )}
          {pending === 'accept_risk' && (
            <textarea
              value={riskReason}
              onChange={(e) => setRiskReason(e.target.value)}
              rows={3}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
              placeholder={tProblems('riskReasonPlaceholder')}
            />
          )}
          {pending === 'cancel' && (
            <textarea
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              rows={3}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
              placeholder={tProblems('cancelReasonPlaceholder')}
            />
          )}
          {pending === 'duplicate' && (
            <div className="space-y-2">
              <input
                value={duplicateQuery}
                onChange={(e) => void searchDuplicates(e.target.value)}
                placeholder={tProblems('searchDuplicatePlaceholder')}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
              />
              {duplicateResults.map((row) => (
                <button
                  key={row.id}
                  type="button"
                  onClick={() => setDuplicateOfId(row.id)}
                  className={`w-full text-left p-2 rounded-lg border ${duplicateOfId === row.id ? 'border-primary bg-primary/5' : 'border-gray-200'}`}
                >
                  <span className="text-xs text-gray-500">{row.number}</span>
                  <p className="text-sm text-gray-900">{row.title}</p>
                </button>
              ))}
            </div>
          )}
          <div className="flex gap-2">
            <Button
              size="sm"
              disabled={busy}
              onClick={() => {
                if (pending === 'resolve' || pending === 'complete') void run(pending, { resolution_notes: resolutionNotes });
                if (pending === 'accept_risk') void run(pending, { risk_accepted_reason: riskReason });
                if (pending === 'cancel') void run(pending, { cancel_reason: cancelReason });
                if (pending === 'duplicate') void run(pending, { duplicate_of_id: duplicateOfId });
              }}
            >
              {tActions('confirm')}
            </Button>
            <Button size="sm" variant="outline" onClick={() => setPending(null)}>{tActions('cancel')}</Button>
          </div>
        </div>
      )}
    </Card>
  );
}
