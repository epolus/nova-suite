/* SPDX-License-Identifier: AGPL-3.0-only */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import {
  Background,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useTranslations } from 'use-intl';
import { cmdb, type CIRelationship, type CiWorkOverlay } from '../../api/client';
import Card from '../../components/Card';
import CiGraphNode from './CiGraphNode';
import {
  GRAPH_MAX_DEPTH,
  GRAPH_MAX_NODES,
  ciLabel,
  hopDepth,
  layoutGraph,
  mergeNeighborhood,
  neighborhoodFromRelationships,
  overlayAlert,
  pruneUnreachable,
  type GraphCi,
  type GraphEdge,
} from './cmdbGraph';

const nodeTypes = { ci: CiGraphNode };

function FitGraphView({ revision }: { revision: string }) {
  const { fitView, getNodes } = useReactFlow();

  useEffect(() => {
    let cancelled = false;
    let tries = 0;
    let frame = 0;

    const attempt = () => {
      if (cancelled) return;
      const current = getNodes();
      const measured = current.length > 0 && current.every((node) => {
        const width = node.measured?.width ?? node.width;
        const height = node.measured?.height ?? node.height;
        return Boolean(width && height);
      });
      if (measured || tries >= 30) {
        void fitView({
          padding: { top: '24px', right: '220px', bottom: '170px', left: '56px' },
          duration: 220,
          maxZoom: 1,
        });
        return;
      }
      tries += 1;
      frame = requestAnimationFrame(attempt);
    };

    frame = requestAnimationFrame(attempt);
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
  }, [fitView, getNodes, revision]);

  return null;
}

export default function CiDependencyGraph({
  root,
  outgoing,
  incoming,
  selectedFlowEdgeId,
  setSelectedFlowEdgeId,
  title,
  hint,
}: {
  root: GraphCi;
  outgoing: CIRelationship[];
  incoming: CIRelationship[];
  selectedFlowEdgeId: string | null;
  setSelectedFlowEdgeId: (v: string | null) => void;
  title: string;
  hint: string;
}) {
  const tCmdb = useTranslations('pages.cmdb');
  const initial = neighborhoodFromRelationships(root, outgoing, incoming);
  const graphKey = [
    root.id,
    root.name,
    root.display_name ?? '',
    root.status ?? '',
    root.class_name ?? '',
    root.class_display_name ?? '',
    outgoing.map((rel) => rel.id).join(','),
    incoming.map((rel) => rel.id).join(','),
  ].join('|');
  const [cis, setCis] = useState<GraphCi[]>(initial.cis);
  const [edges, setEdges] = useState<GraphEdge[]>(initial.edges);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set([root.id]));
  const [selectedId, setSelectedId] = useState<string>(root.id);
  const [overlay, setOverlay] = useState<Record<string, CiWorkOverlay>>({});
  const [truncated, setTruncated] = useState(false);
  const [expandingId, setExpandingId] = useState<string | null>(null);
  const [prevGraphKey, setPrevGraphKey] = useState(graphKey);

  if (graphKey !== prevGraphKey) {
    setPrevGraphKey(graphKey);
    setCis(initial.cis);
    setEdges(initial.edges);
    setExpandedIds(new Set([root.id]));
    setSelectedId(root.id);
    setTruncated(false);
  }

  useEffect(() => {
    if (cis.length === 0) return;
    let cancelled = false;
    cmdb.workOverlay(cis.map((ci) => ci.id)).then((res) => {
      if (cancelled) return;
      const next: Record<string, CiWorkOverlay> = {};
      for (const item of res.items) next[item.ci_id] = item;
      setOverlay(next);
    }).catch(() => {
      if (!cancelled) setOverlay({});
    });
    return () => { cancelled = true; };
  }, [cis]);

  const graphRevision = [
    cis.map((ci) => ci.id).join(','),
    edges.map((edge) => edge.id).join(','),
    cis.map((ci) => {
      const work = overlay[ci.id];
      return `${ci.id}:${work?.open_incidents ?? 0}:${work?.open_changes ?? 0}`;
    }).join(','),
  ].join('|');

  const toggleExpand = useCallback(async (ciId: string) => {
    if (ciId === root.id) return;
    if (expandedIds.has(ciId)) {
      const nextExpanded = new Set(expandedIds);
      nextExpanded.delete(ciId);
      const pruned = pruneUnreachable(root.id, nextExpanded, cis, edges);
      setExpandedIds(pruned.expandedIds);
      setCis(pruned.cis);
      setEdges(pruned.edges);
      setSelectedId((current) => (pruned.cis.some((ci) => ci.id === current) ? current : root.id));
      return;
    }
    const depth = hopDepth(root.id, edges).get(ciId) ?? 0;
    if (depth >= GRAPH_MAX_DEPTH) {
      setTruncated(true);
      return;
    }
    setExpandingId(ciId);
    try {
      const detail = await cmdb.item(ciId);
      const neighborhood = neighborhoodFromRelationships(
        {
          id: detail.id,
          name: detail.name,
          display_name: detail.display_name,
          status: detail.status,
          class_name: detail.class_name,
          class_display_name: detail.class_display_name,
        },
        detail.relationships.outgoing,
        detail.relationships.incoming,
      );
      const merged = mergeNeighborhood({ cis, edges }, neighborhood, GRAPH_MAX_NODES);
      const nextExpanded = new Set(expandedIds);
      nextExpanded.add(ciId);
      setExpandedIds(nextExpanded);
      setCis(merged.cis);
      setEdges(merged.edges);
      setTruncated(merged.truncated);
    } finally {
      setExpandingId(null);
    }
  }, [cis, edges, expandedIds, root.id]);

  const positions = useMemo(() => layoutGraph(root.id, cis, edges), [root.id, cis, edges]);
  const nodes: Node[] = useMemo(() => cis.map((ci) => {
    const work = overlay[ci.id];
    return {
      id: ci.id,
      type: 'ci',
      position: positions.get(ci.id) ?? { x: 0, y: 0 },
      data: {
        label: ciLabel(ci),
        className: ci.class_display_name || ci.class_name,
        status: ci.status,
        isRoot: ci.id === root.id,
        expanded: expandedIds.has(ci.id),
        canExpand: ci.id !== root.id,
        incidentCount: work?.open_incidents ?? 0,
        changeCount: work?.open_changes ?? 0,
        alert: overlayAlert(work),
        expandLabel: expandingId === ci.id ? tCmdb('expandingNode') : tCmdb('expandNode'),
        collapseLabel: tCmdb('collapseNode'),
        onToggleExpand: () => { void toggleExpand(ci.id); },
      },
    };
  }), [cis, overlay, positions, root.id, expandedIds, expandingId, tCmdb, toggleExpand]);

  const flowEdges: Edge[] = useMemo(() => edges.map((edge) => ({
    id: edge.id,
    source: edge.source,
    target: edge.target,
    label: edge.relationship_type,
    markerEnd: { type: MarkerType.ArrowClosed },
    data: { relationshipId: edge.relationshipId },
    animated: edge.relationship_type === 'depends_on',
    selected: edge.id === selectedFlowEdgeId,
  })), [edges, selectedFlowEdgeId]);

  const selected = cis.find((ci) => ci.id === selectedId) ?? root;
  const selectedWork = overlay[selected.id];

  return (
    <Card>
      <div className="flex items-center justify-between mb-3">
        <h3 className="font-semibold text-gray-900">{title}</h3>
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_280px] gap-4">
        <div className="cmdb-relationship-flow h-[460px] border border-gray-200 rounded-lg overflow-hidden bg-white">
          <ReactFlowProvider>
            <ReactFlow
              nodes={nodes}
              edges={flowEdges}
              nodeTypes={nodeTypes}
              fitView
              onEdgeClick={(_, edge) => setSelectedFlowEdgeId(edge.id)}
              onPaneClick={() => {
                setSelectedFlowEdgeId(null);
                setSelectedId(root.id);
              }}
              onNodeClick={(_, node) => {
                setSelectedId(node.id);
                setSelectedFlowEdgeId(null);
              }}
              nodesDraggable={false}
              nodesConnectable={false}
              elementsSelectable
            >
              <FitGraphView revision={graphRevision} />
              <Background />
              <MiniMap />
              <Controls />
            </ReactFlow>
          </ReactFlowProvider>
        </div>
        <div className="rounded-lg border border-gray-200 p-4 space-y-3">
          <div>
            <p className="text-sm font-semibold text-gray-900">{ciLabel(selected)}</p>
            <p className="text-xs text-gray-500 mt-0.5">
              {[selected.class_display_name || selected.class_name, selected.status].filter(Boolean).join(' · ')}
            </p>
          </div>
          <Link to={`/cmdb/${selected.id}`} className="inline-flex text-sm font-medium text-primary hover:underline">
            {tCmdb('openCi')}
          </Link>
          {selected.id !== root.id && (
            <button
              type="button"
              onClick={() => { void toggleExpand(selected.id); }}
              className="block text-sm font-medium text-primary hover:underline"
            >
              {expandedIds.has(selected.id) ? tCmdb('collapseNode') : tCmdb('expandNode')}
            </button>
          )}
          <div>
            <p className="text-xs font-medium text-gray-500 mb-1">{tCmdb('openIncidents')}</p>
            {(selectedWork?.incidents.length ?? 0) === 0 ? (
              <p className="text-xs text-gray-400">{tCmdb('noOpenIncidents')}</p>
            ) : selectedWork!.incidents.map((inc) => (
              <Link key={inc.id} to={`/incidents/${inc.id}`} className="block py-1 text-sm text-primary hover:underline">
                {inc.number} · {inc.title}
              </Link>
            ))}
          </div>
          <div>
            <p className="text-xs font-medium text-gray-500 mb-1">{tCmdb('openChanges')}</p>
            {(selectedWork?.changes.length ?? 0) === 0 ? (
              <p className="text-xs text-gray-400">{tCmdb('noOpenChanges')}</p>
            ) : selectedWork!.changes.map((chg) => (
              <Link key={chg.id} to={`/changes/${chg.id}`} className="block py-1 text-sm text-primary hover:underline">
                {chg.number} · {chg.title}
              </Link>
            ))}
          </div>
        </div>
      </div>
      {truncated && <p className="text-xs text-amber-700 mt-2">{tCmdb('graphLimitReached')}</p>}
      <p className="text-xs text-gray-500 mt-2">{hint}</p>
    </Card>
  );
}
