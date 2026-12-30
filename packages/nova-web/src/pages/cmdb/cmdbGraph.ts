/* SPDX-License-Identifier: AGPL-3.0-only */
import type { CIRelationship, CiWorkOverlay } from '../../api/client';

export const GRAPH_MAX_NODES = 80;
export const GRAPH_MAX_DEPTH = 4;

export type GraphCi = {
  id: string;
  name: string;
  display_name?: string | null;
  status?: string;
  class_name?: string;
  class_display_name?: string;
};

export type GraphEdge = {
  id: string;
  source: string;
  target: string;
  relationship_type: string;
  relationshipId: string;
};

export function ciLabel(ci: GraphCi): string {
  return ci.display_name || ci.name || ci.id;
}

export function neighborhoodFromRelationships(
  root: GraphCi,
  outgoing: CIRelationship[],
  incoming: CIRelationship[],
): { cis: GraphCi[]; edges: GraphEdge[] } {
  const cis = new Map<string, GraphCi>();
  cis.set(root.id, root);
  const edges: GraphEdge[] = [];

  for (const rel of outgoing) {
    cis.set(rel.target_ci_id, {
      id: rel.target_ci_id,
      name: rel.target_name || rel.target_ci_id,
      display_name: rel.target_display_name,
      status: rel.target_status,
      class_name: rel.target_class_name,
      class_display_name: rel.target_class_display_name,
    });
    edges.push({
      id: `rel-${rel.id}`,
      source: root.id,
      target: rel.target_ci_id,
      relationship_type: rel.relationship_type,
      relationshipId: rel.id,
    });
  }

  for (const rel of incoming) {
    cis.set(rel.source_ci_id, {
      id: rel.source_ci_id,
      name: rel.source_name || rel.source_ci_id,
      display_name: rel.source_display_name,
      status: rel.source_status,
      class_name: rel.source_class_name,
      class_display_name: rel.source_class_display_name,
    });
    edges.push({
      id: `rel-${rel.id}`,
      source: rel.source_ci_id,
      target: root.id,
      relationship_type: rel.relationship_type,
      relationshipId: rel.id,
    });
  }

  return { cis: [...cis.values()], edges };
}

export function mergeNeighborhood(
  current: { cis: GraphCi[]; edges: GraphEdge[] },
  next: { cis: GraphCi[]; edges: GraphEdge[] },
  maxNodes = GRAPH_MAX_NODES,
): { cis: GraphCi[]; edges: GraphEdge[]; truncated: boolean } {
  const cis = new Map(current.cis.map((ci) => [ci.id, ci]));
  let truncated = false;
  for (const ci of next.cis) {
    if (!cis.has(ci.id) && cis.size >= maxNodes) {
      truncated = true;
      continue;
    }
    cis.set(ci.id, { ...cis.get(ci.id), ...ci });
  }
  const allowed = new Set(cis.keys());
  const edges = new Map(current.edges.map((edge) => [edge.id, edge]));
  for (const edge of next.edges) {
    if (allowed.has(edge.source) && allowed.has(edge.target)) edges.set(edge.id, edge);
  }
  return { cis: [...cis.values()], edges: [...edges.values()], truncated };
}

export function reachableFromRoot(
  rootId: string,
  expandedIds: Set<string>,
  edges: GraphEdge[],
): Set<string> {
  const adj = new Map<string, string[]>();
  for (const edge of edges) {
    adj.set(edge.source, [...(adj.get(edge.source) ?? []), edge.target]);
    adj.set(edge.target, [...(adj.get(edge.target) ?? []), edge.source]);
  }
  const seen = new Set<string>([rootId]);
  const queue = [rootId];
  while (queue.length > 0) {
    const id = queue.shift()!;
    if (id !== rootId && !expandedIds.has(id)) continue;
    for (const next of adj.get(id) ?? []) {
      if (seen.has(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  return seen;
}

export function pruneUnreachable(
  rootId: string,
  expandedIds: Set<string>,
  cis: GraphCi[],
  edges: GraphEdge[],
): { cis: GraphCi[]; edges: GraphEdge[]; expandedIds: Set<string> } {
  const keep = reachableFromRoot(rootId, expandedIds, edges);
  return {
    cis: cis.filter((ci) => keep.has(ci.id)),
    edges: edges.filter((edge) => keep.has(edge.source) && keep.has(edge.target)),
    expandedIds: new Set([...expandedIds].filter((id) => keep.has(id))),
  };
}

export function hopDepth(rootId: string, edges: GraphEdge[]): Map<string, number> {
  const adj = new Map<string, string[]>();
  for (const edge of edges) {
    adj.set(edge.source, [...(adj.get(edge.source) ?? []), edge.target]);
    adj.set(edge.target, [...(adj.get(edge.target) ?? []), edge.source]);
  }
  const depth = new Map<string, number>([[rootId, 0]]);
  const queue = [rootId];
  while (queue.length > 0) {
    const id = queue.shift()!;
    const nextDepth = (depth.get(id) ?? 0) + 1;
    for (const next of adj.get(id) ?? []) {
      if (depth.has(next)) continue;
      depth.set(next, nextDepth);
      queue.push(next);
    }
  }
  return depth;
}

export function layoutGraph(rootId: string, cis: GraphCi[], edges: GraphEdge[]): Map<string, { x: number; y: number }> {
  const depth = hopDepth(rootId, edges);
  const columns = new Map<number, GraphCi[]>();
  for (const ci of cis) {
    const d = depth.get(ci.id) ?? 0;
    columns.set(d, [...(columns.get(d) ?? []), ci]);
  }
  const positions = new Map<string, { x: number; y: number }>();
  for (const [d, nodes] of columns) {
    nodes.forEach((ci, idx) => {
      positions.set(ci.id, { x: 80 + d * 260, y: 40 + idx * 110 });
    });
  }
  return positions;
}

export function overlayAlert(overlay: CiWorkOverlay | undefined): boolean {
  if (!overlay) return false;
  return overlay.open_p1_p2 > 0 || overlay.implementing_changes > 0;
}

export function isOpenIncidentStatus(status: string): boolean {
  return !['resolved', 'closed', 'cancelled'].includes(status);
}

export function isOpenChangeStatus(status: string): boolean {
  return !['closed', 'cancelled', 'rejected'].includes(status);
}
