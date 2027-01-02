/* SPDX-License-Identifier: AGPL-3.0-only */
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useTranslations } from 'use-intl';
import { changes as changesApi, cmdb, releases } from '@/api/client';
import type { Release, ReleaseChangeLink, ReleaseCiLink } from '@/api/client';
import Card from '@/components/Card';

export function ReleaseChangesCard({
  releaseId,
  linkedChanges,
  canManage,
  onUpdated,
  onError,
}: {
  releaseId: string;
  linkedChanges: ReleaseChangeLink[];
  canManage: boolean;
  onUpdated: (release: Release) => void;
  onError: (message: string) => void;
}) {
  const t = useTranslations('pages.releases');
  const tActions = useTranslations('common.actions');
  const [changeSearch, setChangeSearch] = useState('');
  const [changeResults, setChangeResults] = useState<Array<{ id: string; number: string; title: string }>>([]);
  const inputCls = 'w-full px-3 py-2 border border-gray-200 rounded-lg text-sm outline-hidden focus:ring-2 focus:ring-ring';

  useEffect(() => {
    if (!changeSearch.trim()) return;
    const handle = window.setTimeout(() => {
      changesApi.list({ search: changeSearch.trim() }, 1, 8)
        .then((res) => setChangeResults(res.changes.map((c) => ({ id: c.id, number: c.number, title: c.title }))))
        .catch(() => setChangeResults([]));
    }, 200);
    return () => window.clearTimeout(handle);
  }, [changeSearch]);

  const visibleResults = changeSearch.trim()
    ? changeResults.filter((c) => !linkedChanges.some((linked) => linked.change_id === c.id))
    : [];

  const mutate = async (fn: () => Promise<Release>) => {
    try {
      onUpdated(await fn());
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : t('saveFailed'));
    }
  };

  return (
    <Card>
      <h3 className="font-semibold text-gray-900 mb-4">{t('linkedChanges')}</h3>
      <div className="space-y-2 mb-3">
        {linkedChanges.length === 0 && <p className="text-sm text-gray-400">{t('noLinkedChanges')}</p>}
        {linkedChanges.map((change) => (
          <div key={change.change_id} className="flex items-center justify-between gap-2">
            <Link to={`/changes/${change.change_id}`} className="text-sm text-primary hover:underline">
              {change.number} · {change.title}
            </Link>
            {canManage && (
              <button type="button" className="text-xs text-gray-500 hover:text-red-600" onClick={() => { void mutate(() => releases.unlinkChange(releaseId, change.change_id)); }}>
                {tActions('remove')}
              </button>
            )}
          </div>
        ))}
      </div>
      {canManage && (
        <>
          <input value={changeSearch} onChange={(e) => setChangeSearch(e.target.value)} placeholder={t('searchChanges')} className={inputCls} />
          <div className="mt-2 space-y-1">
            {visibleResults.map((change) => (
              <button
                key={change.id}
                type="button"
                className="block w-full text-left text-sm px-2 py-1 rounded hover:bg-gray-50"
                onClick={() => {
                  setChangeSearch('');
                  void mutate(() => releases.linkChange(releaseId, change.id));
                }}
              >
                {change.number} · {change.title}
              </button>
            ))}
          </div>
        </>
      )}
    </Card>
  );
}

export function ReleaseCisCard({
  releaseId,
  linkedCis,
  canManage,
  onUpdated,
  onError,
}: {
  releaseId: string;
  linkedCis: ReleaseCiLink[];
  canManage: boolean;
  onUpdated: (release: Release) => void;
  onError: (message: string) => void;
}) {
  const t = useTranslations('pages.releases');
  const tActions = useTranslations('common.actions');
  const tTable = useTranslations('common.table');
  const [ciSearch, setCiSearch] = useState('');
  const [ciResults, setCiResults] = useState<Array<{ id: string; name: string; display_name: string }>>([]);
  const inputCls = 'w-full px-3 py-2 border border-gray-200 rounded-lg text-sm outline-hidden focus:ring-2 focus:ring-ring';

  useEffect(() => {
    if (!ciSearch.trim()) return;
    const handle = window.setTimeout(() => {
      cmdb.items({ search: ciSearch.trim() }, 1, 8)
        .then((res) => setCiResults(res.items.map((ci) => ({ id: ci.id, name: ci.name, display_name: ci.display_name }))))
        .catch(() => setCiResults([]));
    }, 200);
    return () => window.clearTimeout(handle);
  }, [ciSearch]);

  const visibleResults = ciSearch.trim()
    ? ciResults.filter((ci) => !linkedCis.some((linked) => linked.ci_id === ci.id))
    : [];

  const mutate = async (fn: () => Promise<Release>) => {
    try {
      onUpdated(await fn());
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : t('saveFailed'));
    }
  };

  return (
    <Card>
      <h3 className="font-semibold text-gray-900 mb-4">{t('linkedCis')}</h3>
      <div className="space-y-2 mb-3">
        {linkedCis.length === 0 && <p className="text-sm text-gray-400">{t('noLinkedCis')}</p>}
        {linkedCis.map((ci) => (
          <div key={ci.ci_id} className="flex items-center justify-between gap-2">
            <Link to={`/cmdb/${ci.ci_id}`} className="text-sm text-primary hover:underline">
              {ci.display_name || ci.name}
            </Link>
            {canManage && (
              <button type="button" className="text-xs text-gray-500 hover:text-red-600" onClick={() => { void mutate(() => releases.unlinkCi(releaseId, ci.ci_id)); }}>
                {tActions('remove')}
              </button>
            )}
          </div>
        ))}
      </div>
      {canManage && (
        <>
          <input value={ciSearch} onChange={(e) => setCiSearch(e.target.value)} placeholder={t('searchCis')} className={inputCls} />
          <div className="mt-2 space-y-1">
            {visibleResults.map((ci) => (
              <button
                key={ci.id}
                type="button"
                className="block w-full text-left text-sm px-2 py-1 rounded hover:bg-gray-50"
                onClick={() => {
                  setCiSearch('');
                  void mutate(() => releases.linkCi(releaseId, ci.id));
                }}
              >
                {ci.display_name || ci.name || tTable('emDash')}
              </button>
            ))}
          </div>
        </>
      )}
    </Card>
  );
}
