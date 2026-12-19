/* SPDX-License-Identifier: AGPL-3.0-only */
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useTranslations } from 'use-intl';
import { problems as problemsApi } from '@/api/client';
import type { KnownError } from '@/api/client';
import PageHeader from '../../components/PageHeader';
import SearchBar from '../../components/SearchBar';
import Spinner from '../../components/Spinner';
import Badge from '../../components/Badge';

export default function KnownErrorsPage() {
  const tProblems = useTranslations('pages.problems');
  const tStates = useTranslations('common.states');
  const [query, setQuery] = useState('');
  const [activeOnly, setActiveOnly] = useState(true);
  const [rows, setRows] = useState<KnownError[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    const handle = setTimeout(() => {
      setLoading(true);
      problemsApi.knownErrorDatabase({ q: query.trim() || undefined, active: activeOnly })
        .then((res) => {
          if (!cancelled) {
            setRows(res.known_errors);
            setError('');
          }
        })
        .catch((err: unknown) => {
          if (!cancelled) setError(err instanceof Error ? err.message : tProblems('knownErrorLoadFailed'));
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [query, activeOnly, tProblems]);

  return (
    <>
      <PageHeader title={tProblems('knownErrorDatabase')} description={tProblems('knownErrorDatabaseDescription')} />
      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <div className="w-full sm:w-80">
          <SearchBar value={query} onChange={setQuery} placeholder={tProblems('knownErrorSearchPlaceholder')} />
        </div>
        <label className="inline-flex items-center gap-2 text-sm text-gray-600">
          <input type="checkbox" checked={activeOnly} onChange={(e) => setActiveOnly(e.target.checked)} />
          {tProblems('activeKnownErrorsOnly')}
        </label>
      </div>
      {error && <p className="text-sm text-red-600 mb-3">{error}</p>}
      {loading ? <Spinner /> : (
        <div className="space-y-3">
          {rows.map((row) => (
            <div key={row.id} className="p-4 bg-white border border-gray-200 rounded-xl space-y-2">
              <div className="flex items-start gap-3">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-gray-900">{row.title}</p>
                  <p className="text-xs text-gray-500">
                    <Link to={`/problems/${row.problem_id}`} className="text-primary hover:underline">
                      {row.problem_number || row.problem_id}
                    </Link>
                    {row.affected_ci_name ? ` · ${row.affected_ci_name}` : ''}
                  </p>
                </div>
                {row.severity && <Badge value={row.severity} />}
                <span className="text-xs text-gray-500">{row.is_active ? tStates('active') : tStates('inactive')}</span>
              </div>
              {row.root_cause && <p className="text-sm text-gray-700"><span className="text-xs text-gray-500">{tProblems('rootCause')}: </span>{row.root_cause}</p>}
              <p className="text-sm text-gray-700"><span className="text-xs text-gray-500">{tProblems('symptoms')}: </span>{row.symptoms}</p>
              <p className="text-sm text-gray-700"><span className="text-xs text-gray-500">{tProblems('workaround')}: </span>{row.workaround}</p>
            </div>
          ))}
          {rows.length === 0 && <p className="text-sm text-gray-400 text-center py-8">{tProblems('noKnownErrorMatches')}</p>}
        </div>
      )}
    </>
  );
}
