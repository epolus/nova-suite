/* SPDX-License-Identifier: AGPL-3.0-only */
import { useState } from 'react';
import { useTranslations } from 'use-intl';
import { knowledge, type KnowledgeFeedback } from '../../api/client';
import { Button } from '../../components/ui/button';

const inputCls = 'w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-ring focus:border-ring outline-hidden bg-white';

export function FeedbackBlock({
  articleId,
  feedback,
  onChanged,
  canResolve,
}: {
  articleId: string;
  feedback: KnowledgeFeedback[];
  onChanged: () => void;
  canResolve: boolean;
}) {
  const t = useTranslations('pages.knowledge');
  const [body, setBody] = useState('');
  const submit = async (kind: 'comment' | 'flag') => {
    if (!body.trim()) return;
    await knowledge.addFeedback(articleId, { kind, body: body.trim() });
    setBody('');
    onChanged();
  };
  return (
    <div className="space-y-3">
      <h3 className="font-semibold text-gray-900">{t('feedback')}</h3>
      {feedback.map((item) => (
        <div key={item.id} className="text-sm border border-gray-100 rounded-lg px-3 py-2">
          <p className="text-xs text-gray-400">{item.kind} · {item.user_name || ''} · {item.status}</p>
          <p className="text-gray-700">{item.body}</p>
          {canResolve && item.status === 'open' && item.kind === 'flag' && (
            <button className="text-xs text-primary" onClick={() => knowledge.resolveFeedback(item.id).then(onChanged)}>{t('resolveFeedback')}</button>
          )}
        </div>
      ))}
      <textarea value={body} onChange={(e) => setBody(e.target.value)} className={inputCls} rows={2} placeholder={t('feedbackPlaceholder')} />
      <div className="flex gap-2">
        <Button size="sm" variant="outline" onClick={() => submit('comment')}>{t('addComment')}</Button>
        <Button size="sm" variant="outline" onClick={() => submit('flag')}>{t('flagArticle')}</Button>
      </div>
    </div>
  );
}
