/* SPDX-License-Identifier: AGPL-3.0-only */
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { useTranslations, useMessages } from 'use-intl';
import { approvals as approvalsApi, type PendingApproval } from '@/api/client';
import { apiFetch } from '@/api/http';
import Spinner from '@/components/Spinner';
import EmptyState from '@/components/EmptyState';
import { useDialogFocus } from '@/hooks/useDialogFocus';
import { formatDate } from '@/utils/dateTime';
import type { TodoScopeConfig } from './todoConfig';
import { useLocaleContext } from '@/context/LocaleContext';

function hasNestedKey(messages: unknown, path: string): boolean {
  const parts = path.split('.');
  let current: unknown = messages;
  for (const part of parts) {
    if (!current || typeof current !== 'object' || !(part in (current as object))) return false;
    current = (current as Record<string, unknown>)[part];
  }
  return typeof current === 'string';
}

export function ApprovalsTab({ config, onChanged }: { config: TodoScopeConfig; onChanged?: () => void }) {
  const { locale } = useLocaleContext();
  const t = useTranslations('pages.ess.approvals');
  const tTodo = useTranslations('pages.todo');
  const tActions = useTranslations('common.actions');
  const messages = useMessages();
  const navigate = useNavigate();
  const [items, setItems] = useState<PendingApproval[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modal, setModal] = useState<{ item: PendingApproval; action: 'approved' | 'rejected' } | null>(null);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const dialogRef = useDialogFocus(!!modal, () => setModal(null));
  const fetchKey = `${config.scope}|${refreshNonce}`;
  const [prevFetchKey, setPrevFetchKey] = useState(fetchKey);
  if (fetchKey !== prevFetchKey) {
    setPrevFetchKey(fetchKey);
    setLoading(true);
  }

  useEffect(() => {
    let cancelled = false;
    approvalsApi.list(config.scope).then(({ approvals }) => {
      if (cancelled) return;
      setItems(approvals);
      setError('');
      setLoading(false);
    }).catch((err: unknown) => {
      if (cancelled) return;
      setItems([]);
      setError(err instanceof Error ? err.message : tTodo('loadFailed'));
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [config.scope, fetchKey, tTodo, locale]);

  const decide = async () => {
    if (!modal) return;
    if (modal.action === 'rejected' && !notes.trim()) return;
    setSubmitting(true);
    try {
      const { item, action } = modal;
      const path = item.type === 'change'
        ? `/changes/${item.entity_id}/approvals/${item.approval_id}/decision`
        : item.type === 'knowledge'
          ? `/knowledge/articles/${item.entity_id}/approvals/${item.approval_id}/decision`
          : `/requests/${item.entity_id}/tasks/${item.approval_id}/complete`;
      const body = item.type === 'request'
        ? { outcome: action, notes }
        : { decision: action, notes };
      const response = await apiFetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!response.ok) throw new Error(t('decisionFailed'));
      setModal(null);
      setNotes('');
      setRefreshNonce((n) => n + 1);
      onChanged?.();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('decisionFailed'));
    } finally {
      setSubmitting(false);
    }
  };

  const typeLabel = (type: string) => {
    const path = `pages.ess.approvals.types.${type}`;
    return hasNestedKey(messages, path) ? t(`types.${type}` as 'types.change') : type;
  };

  if (loading) return <Spinner />;

  return (
    <>
      {error && <p className="text-sm text-red-600 mb-3">{error}</p>}
      {items.length === 0 ? (
        <EmptyState title={t('allCaughtUp')} description={tTodo(config.scope === 'me' ? 'emptyApprovalsMe' : 'emptyApprovalsGroup')} />
      ) : (
        <div className="space-y-3">
          {items.map((item) => (
            <div key={item.approval_id} className="bg-white rounded-xl border border-gray-200 p-4 flex items-start gap-4">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-0.5">
                  <span className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider">{typeLabel(item.type)}</span>
                  <span className="text-[10px] font-mono text-gray-400">{item.entity_number}</span>
                </div>
                <p className="text-sm font-semibold text-gray-900 truncate">{item.entity_title}</p>
                <p className="text-xs text-gray-400 mt-0.5">{tTodo('waitingSince', { date: formatDate(item.created_at) })}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => navigate(item.type === 'change' ? `/changes/${item.entity_id}` : item.type === 'request' ? `/requests/${item.entity_id}` : `/knowledge?articleId=${item.entity_id}`)}
                  className="px-3 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-100 rounded-lg border border-gray-200"
                >
                  {tActions('view')}
                </button>
                <button
                  type="button"
                  onClick={() => { setNotes(''); setModal({ item, action: 'rejected' }); }}
                  className="px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 rounded-lg border border-red-200"
                >
                  {tActions('reject')}
                </button>
                <button
                  type="button"
                  onClick={() => { setNotes(''); setModal({ item, action: 'approved' }); }}
                  className="px-3 py-1.5 text-xs font-medium text-white rounded-lg bg-primary"
                >
                  {tActions('approve')}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      {modal && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div ref={dialogRef} role="dialog" aria-modal="true" className="bg-white rounded-xl shadow-xl w-full max-w-md p-6">
            <h3 className="text-base font-semibold text-gray-900 mb-3">
              {modal.action === 'rejected' ? t('rejectTitle', { type: typeLabel(modal.item.type) }) : t('approveTitle', { type: typeLabel(modal.item.type) })}
            </h3>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
              placeholder={modal.action === 'rejected' ? t('rejectReasonPlaceholder') : t('optionalNotesPlaceholder')}
            />
            <div className="flex justify-end gap-2 mt-4">
              <button type="button" onClick={() => setModal(null)} className="px-4 py-2 text-sm">{tActions('cancel')}</button>
              <button
                type="button"
                disabled={submitting || (modal.action === 'rejected' && !notes.trim())}
                onClick={() => void decide()}
                className="px-4 py-2 text-sm font-medium text-white rounded-lg bg-primary disabled:opacity-50"
              >
                {modal.action === 'rejected' ? tActions('reject') : tActions('approve')}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
