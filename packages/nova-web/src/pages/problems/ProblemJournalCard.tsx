/* SPDX-License-Identifier: AGPL-3.0-only */
import { useEffect, useState, type FormEvent } from 'react';
import { useTranslations } from 'use-intl';
import { problems as problemsApi } from '@/api/client';
import type { ProblemJournalEntry } from '@/api/client';
import Card from '@/components/Card';
import Badge from '@/components/Badge';
import { formatDateTime } from '@/utils/dateTime';

export function ProblemJournalCard({ problemId, revision }: { problemId: string; revision: number }) {
  const tProblems = useTranslations('pages.problems');
  const tStates = useTranslations('common.states');
  const [entries, setEntries] = useState<ProblemJournalEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [content, setContent] = useState('');
  const [entryType, setEntryType] = useState<'comment' | 'work_note'>('work_note');
  const [posting, setPosting] = useState(false);
  const [error, setError] = useState('');

  const loadKey = `${problemId}:${revision}`;
  const [prevKey, setPrevKey] = useState(loadKey);
  if (loadKey !== prevKey) {
    setPrevKey(loadKey);
    setLoading(true);
  }

  useEffect(() => {
    let cancelled = false;
    problemsApi.journal(problemId)
      .then((res) => {
        if (!cancelled) setEntries(res.entries);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : tProblems('journalFailed'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [problemId, revision, tProblems]);

  const post = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = content.trim();
    if (!trimmed) return;
    setPosting(true);
    setError('');
    try {
      await problemsApi.addJournal(problemId, { entry_type: entryType, content: trimmed });
      setContent('');
      const res = await problemsApi.journal(problemId);
      setEntries(res.entries);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : tProblems('journalFailed'));
    } finally {
      setPosting(false);
    }
  };

  return (
    <Card>
      <h3 className="font-semibold text-gray-900 mb-4">{tProblems('activityJournal')}</h3>
      {error && <p className="text-sm text-red-600 mb-3">{error}</p>}
      <form onSubmit={(event) => void post(event)} className="mb-4">
        <label htmlFor="problem-journal" className="sr-only">{tProblems('journalPlaceholder')}</label>
        <textarea
          id="problem-journal"
          name="journal"
          value={content}
          onChange={(event) => setContent(event.target.value)}
          placeholder={tProblems('journalPlaceholder')}
          rows={2}
          className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-ring focus:border-ring outline-hidden resize-none"
        />
        <div className="flex items-center gap-3 mt-2">
          <label htmlFor="problem-journal-type" className="sr-only">{tProblems('journalWorkNote')}</label>
          <select
            id="problem-journal-type"
            name="entry_type"
            value={entryType}
            onChange={(event) => setEntryType(event.target.value as 'comment' | 'work_note')}
            className="px-2 py-1 border border-gray-200 rounded-lg text-xs bg-white"
          >
            <option value="work_note">{tProblems('journalWorkNote')}</option>
            <option value="comment">{tProblems('journalComment')}</option>
          </select>
          <button type="submit" disabled={!content.trim() || posting} className="ml-auto px-3 py-1 bg-primary text-primary-foreground rounded-sm text-xs font-medium hover:bg-primary/90 disabled:opacity-40">
            {tProblems('journalPost')}
          </button>
        </div>
      </form>
      <div className="space-y-3 divide-y divide-gray-50">
        {loading ? (
          <p className="text-sm text-gray-500 text-center py-4">{tStates('loading')}</p>
        ) : entries.map((entry) => (
          <div key={entry.id} className="pt-3 first:pt-0">
            <div className="flex items-center gap-2 mb-1">
              <span className="text-sm font-medium text-gray-900">{entry.author_name}</span>
              <Badge value={entry.entry_type} />
              <span className="text-xs text-gray-400 ml-auto">{formatDateTime(entry.created_at)}</span>
            </div>
            <p className="text-sm text-gray-700 whitespace-pre-wrap">{entry.content}</p>
          </div>
        ))}
        {!loading && entries.length === 0 && (
          <p className="text-sm text-gray-400 text-center py-4">{tProblems('noActivity')}</p>
        )}
      </div>
    </Card>
  );
}
