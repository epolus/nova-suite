/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import {
  mergeNeighborhood,
  neighborhoodFromRelationships,
  pruneUnreachable,
  reachableFromRoot,
} from './cmdbGraph';
import type { CIRelationship } from '../../api/client';

const root = { id: 'root', name: 'Root' };

function rel(partial: Partial<CIRelationship> & Pick<CIRelationship, 'id' | 'source_ci_id' | 'target_ci_id'>): CIRelationship {
  return {
    relationship_type: 'depends_on',
    notes: null,
    ...partial,
  };
}

describe('cmdb graph expand/collapse', () => {
  it('starts with one-hop neighbors', () => {
    const graph = neighborhoodFromRelationships(root, [
      rel({ id: 'e1', source_ci_id: 'root', target_ci_id: 'db', target_name: 'DB' }),
    ], []);
    expect(graph.cis.map((ci) => ci.id).sort()).toEqual(['db', 'root']);
  });

  it('merges an expanded neighbor without dropping the root', () => {
    const base = neighborhoodFromRelationships(root, [
      rel({ id: 'e1', source_ci_id: 'root', target_ci_id: 'api', target_name: 'API' }),
    ], []);
    const next = neighborhoodFromRelationships(
      { id: 'api', name: 'API' },
      [rel({ id: 'e2', source_ci_id: 'api', target_ci_id: 'db', target_name: 'DB' })],
      [],
    );
    const merged = mergeNeighborhood(base, next);
    expect(merged.cis.map((ci) => ci.id).sort()).toEqual(['api', 'db', 'root']);
    expect(merged.truncated).toBe(false);
  });

  it('collapses nodes that are only reachable through a collapsed neighbor', () => {
    const edges = [
      { id: 'e1', source: 'root', target: 'api', relationship_type: 'depends_on', relationshipId: 'e1' },
      { id: 'e2', source: 'api', target: 'db', relationship_type: 'depends_on', relationshipId: 'e2' },
    ];
    const expanded = reachableFromRoot('root', new Set(['root', 'api']), edges);
    expect([...expanded].sort()).toEqual(['api', 'db', 'root']);
    const collapsed = pruneUnreachable(
      'root',
      new Set(['root']),
      [
        { id: 'root', name: 'Root' },
        { id: 'api', name: 'API' },
        { id: 'db', name: 'DB' },
      ],
      edges,
    );
    expect(collapsed.cis.map((ci) => ci.id).sort()).toEqual(['api', 'root']);
  });

  it('drops expanded flags for nodes removed by a parent collapse', () => {
    const edges = [
      { id: 'e1', source: 'root', target: 'db', relationship_type: 'depends_on', relationshipId: 'e1' },
      { id: 'e2', source: 'api', target: 'db', relationship_type: 'depends_on', relationshipId: 'e2' },
      { id: 'e3', source: 'api', target: 'web', relationship_type: 'runs_on', relationshipId: 'e3' },
    ];
    const collapsed = pruneUnreachable(
      'root',
      new Set(['root', 'api']),
      [
        { id: 'root', name: 'Root' },
        { id: 'db', name: 'DB' },
        { id: 'api', name: 'API' },
        { id: 'web', name: 'Web' },
      ],
      edges,
    );
    expect(collapsed.cis.map((ci) => ci.id).sort()).toEqual(['db', 'root']);
    expect([...collapsed.expandedIds].sort()).toEqual(['root']);
  });
});
