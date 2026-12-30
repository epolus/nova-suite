/* SPDX-License-Identifier: AGPL-3.0-only */
import { useState } from 'react';
import { Link } from 'react-router';
import { useTranslations } from 'use-intl';
import type { ImpactedCI } from '../../api/client';
import Card from '../../components/Card';
import Badge from '../../components/Badge';
import CiDependencyGraph from './CiDependencyGraph';
import type { CIData } from './useCIDetail';

export default function CiImpactTab({ impact, ci }: {
  impact: ImpactedCI[];
  ci: CIData;
}) {
  const tCmdb = useTranslations('pages.cmdb');
  const [selectedFlowEdgeId, setSelectedFlowEdgeId] = useState<string | null>(null);
  return (
    <div className="space-y-6">
      <CiDependencyGraph
        root={{
          id: ci.id,
          name: ci.name,
          display_name: ci.display_name,
          status: ci.status,
          class_name: ci.class_name,
          class_display_name: ci.class_display_name,
        }}
        outgoing={ci.relationships.outgoing}
        incoming={ci.relationships.incoming}
        selectedFlowEdgeId={selectedFlowEdgeId}
        setSelectedFlowEdgeId={setSelectedFlowEdgeId}
        title={tCmdb('impactAnalysis')}
        hint={tCmdb('impactGraphHint')}
      />
      <Card>
        <h3 className="font-semibold text-gray-900 mb-2">{tCmdb('impactAnalysis')}</h3>
        <p className="text-sm text-gray-500 mb-4">{tCmdb('impactDescription', { name: ci.name })}</p>
        {impact.length === 0 ? (
          <p className="text-sm text-gray-400">{tCmdb('noDependentItems')}</p>
        ) : (
          <div className="space-y-2">
            {impact.map((item, i) => (
              <div key={i} className="flex items-center gap-3 py-2 px-3 bg-gray-50 rounded-lg">
                <span className="text-xs font-mono text-gray-400 w-8">L{item.depth}</span>
                <Link to={`/cmdb/${item.ci_id}`} className="text-sm text-primary font-medium hover:text-primary/80">
                  {item.ci_name}
                </Link>
                <Badge value={item.relationship_type} />
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
