/* SPDX-License-Identifier: AGPL-3.0-only */
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useTranslations } from 'use-intl';
import type { Incident, Problem } from '../../api/client';
import Card from '../../components/Card';
import RelatedRecordsCard from '../../components/RelatedRecordsCard';
import { isOpenChangeStatus, isOpenIncidentStatus } from './cmdbGraph';

export type RelatedChange = {
  id: string;
  number: string;
  title: string;
  status: string;
};

export default function CiRelatedWorkTab({
  ciId,
  relatedProblems,
  relatedIncidents,
  relatedChanges,
}: {
  ciId: string;
  relatedProblems: Problem[];
  relatedIncidents: Incident[];
  relatedChanges: RelatedChange[];
}) {
  const tCmdb = useTranslations('pages.cmdb');
  const [showHistory, setShowHistory] = useState(false);

  const incidents = useMemo(
    () => showHistory ? relatedIncidents : relatedIncidents.filter((inc) => isOpenIncidentStatus(inc.status)),
    [relatedIncidents, showHistory],
  );
  const changes = useMemo(
    () => showHistory ? relatedChanges : relatedChanges.filter((chg) => isOpenChangeStatus(chg.status)),
    [relatedChanges, showHistory],
  );

  return (
    <div className="space-y-6">
    <div className="flex justify-end">
      <button
        type="button"
        onClick={() => setShowHistory((v) => !v)}
        className="text-sm font-medium text-primary hover:underline"
      >
        {showHistory ? tCmdb('showOpenWork') : tCmdb('showWorkHistory')}
      </button>
    </div>
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <Card>
        <h3 className="font-semibold text-gray-900 mb-2">{tCmdb('relatedProblems')}</h3>
        {relatedProblems.length === 0 ? (
          <p className="text-sm text-gray-400">{tCmdb('noRelatedProblems')}</p>
        ) : (
          <div className="space-y-2">
            {relatedProblems.map((p) => (
              <Link
                key={p.id}
                to={`/problems/${p.id}`}
                className="block p-3 rounded-lg border border-gray-200 hover:bg-gray-50"
              >
                <p className="text-xs text-primary font-medium">{p.number}</p>
                <p className="text-sm text-gray-900">{p.title}</p>
                <p className="text-xs text-gray-500 mt-0.5">{p.status} • {p.priority}</p>
              </Link>
            ))}
          </div>
        )}
      </Card>

      <Card>
        <h3 className="font-semibold text-gray-900 mb-2">{tCmdb('relatedIncidents')}</h3>
        {incidents.length === 0 ? (
          <p className="text-sm text-gray-400">{tCmdb('noRelatedIncidents')}</p>
        ) : (
          <div className="space-y-2">
            {incidents.map((inc) => (
              <Link
                key={inc.id}
                to={`/incidents/${inc.id}`}
                className="block p-3 rounded-lg border border-gray-200 hover:bg-gray-50"
              >
                <p className="text-xs text-primary font-medium">{inc.number}</p>
                <p className="text-sm text-gray-900">{inc.title}</p>
                <p className="text-xs text-gray-500 mt-0.5">{inc.status} • P{inc.priority}</p>
              </Link>
            ))}
          </div>
        )}
      </Card>

      <Card>
        <h3 className="font-semibold text-gray-900 mb-2">{tCmdb('relatedChanges')}</h3>
        {changes.length === 0 ? (
          <p className="text-sm text-gray-400">{tCmdb('noRelatedChanges')}</p>
        ) : (
          <div className="space-y-2">
            {changes.map((chg) => (
              <Link
                key={chg.id}
                to={`/changes/${chg.id}`}
                className="block p-3 rounded-lg border border-gray-200 hover:bg-gray-50"
              >
                <p className="text-xs text-primary font-medium">{chg.number}</p>
                <p className="text-sm text-gray-900">{chg.title}</p>
                <p className="text-xs text-gray-500 mt-0.5">{chg.status}</p>
              </Link>
            ))}
          </div>
        )}
      </Card>
    </div>
    <RelatedRecordsCard entityType="configuration_item" entityId={ciId} />
    </div>
  );
}
