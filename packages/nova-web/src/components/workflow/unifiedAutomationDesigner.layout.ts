/* SPDX-License-Identifier: AGPL-3.0-only */
import type { Edge, Node } from '@xyflow/react';
import { resolveBuilderNodeType, type UnifiedBuilderNodeData } from './unifiedAutomationDesigner.internals';

export type BuilderLayoutDirection = 'RIGHT' | 'DOWN';

/** Along the flow axis: wide for horizontal (node width + label), tight for vertical. */
const PRIMARY_RIGHT = 400;
const PRIMARY_DOWN = 140;
/** Across branches: tall enough for horizontal stacks; wide enough for vertical side-by-side nodes. */
const CROSS_RIGHT = 130;
const CROSS_DOWN = 340;
const BRANCH_GAP = 24;
const ORIGIN = 80;

type OutEdge = { target: string; label: string };

/** Prefer the happy path first so it stays on the primary spine. */
function branchOrder(label: string): number {
  const l = label.toLowerCase();
  if (l === 'approved' || l === 'true' || l === 'success' || l === 'item' || l === '') return 0;
  if (l === 'rejected' || l === 'false' || l === 'done' || l === 'failure' || l === 'error') return 2;
  return 1;
}

function edgeLabel(edge: Edge): string {
  if (typeof edge.label === 'string') return edge.label;
  const data = edge.data as { label?: unknown } | undefined;
  return typeof data?.label === 'string' ? data.label : '';
}

function toPoint(direction: BuilderLayoutDirection, depth: number, cross: number, primary: number): { x: number; y: number } {
  if (direction === 'RIGHT') {
    return { x: ORIGIN + depth * primary, y: cross };
  }
  return { x: cross, y: ORIGIN + depth * primary };
}

/**
 * Flow layout that keeps the primary branch flat and stacks alternate branches
 * (rejected / false / …) off-axis. Supports left→right and top→bottom.
 */
export function autoLayoutBuilderGraph(
  nodes: Node<UnifiedBuilderNodeData>[],
  edges: Edge[],
  direction: BuilderLayoutDirection = 'RIGHT',
): Node<UnifiedBuilderNodeData>[] {
  const startNode = nodes.find((n) => resolveBuilderNodeType(n) === 'start');
  if (!startNode) return nodes;

  const primary = direction === 'RIGHT' ? PRIMARY_RIGHT : PRIMARY_DOWN;
  const crossPitch = direction === 'RIGHT' ? CROSS_RIGHT : CROSS_DOWN;

  const outs = new Map<string, OutEdge[]>();
  const ins = new Map<string, string[]>();
  for (const edge of edges) {
    const list = outs.get(edge.source) ?? [];
    list.push({ target: edge.target, label: edgeLabel(edge) });
    outs.set(edge.source, list);
    const parents = ins.get(edge.target) ?? [];
    parents.push(edge.source);
    ins.set(edge.target, parents);
  }
  for (const list of outs.values()) {
    list.sort((a, b) => branchOrder(a.label) - branchOrder(b.label) || a.target.localeCompare(b.target));
  }

  const pos = new Map<string, { x: number; y: number }>();
  const placed = new Set<string>();

  const crossOf = (p: { x: number; y: number }) => (direction === 'RIGHT' ? p.y : p.x);
  const primaryOf = (p: { x: number; y: number }) => (direction === 'RIGHT' ? p.x : p.y);
  const setPrimary = (p: { x: number; y: number }, value: number) => {
    if (direction === 'RIGHT') p.x = value;
    else p.y = value;
  };

  const layoutSubtree = (id: string, depth: number, cross: number): { min: number; max: number } => {
    if (placed.has(id)) {
      const existing = pos.get(id)!;
      // A later, longer branch may need this join further along the flow axis.
      const minPrimary = ORIGIN + depth * primary;
      if (primaryOf(existing) < minPrimary) setPrimary(existing, minPrimary);
      return { min: crossOf(existing), max: crossOf(existing) + crossPitch };
    }
    placed.add(id);
    pos.set(id, toPoint(direction, depth, cross, primary));

    const children = [...new Set((outs.get(id) ?? []).map((o) => o.target))];
    if (children.length === 0) return { min: cross, max: cross + crossPitch };

    const only = children.length === 1 ? children[0] : undefined;
    if (only) {
      const child = layoutSubtree(only, depth + 1, cross);
      return { min: Math.min(cross, child.min), max: Math.max(cross + crossPitch, child.max) };
    }

    // First child continues the spine; other branches stack off-axis.
    let min = cross;
    let max = cross + crossPitch;
    let nextCross = cross;
    children.forEach((childId, index) => {
      const childCross = index === 0 ? cross : nextCross;
      const child = layoutSubtree(childId, depth + 1, childCross);
      min = Math.min(min, child.min);
      max = Math.max(max, child.max);
      nextCross = child.max + BRANCH_GAP;
    });
    return { min, max };
  };

  layoutSubtree(startNode.id, 0, ORIGIN);

  // Push join nodes past every parent so back-edges don't cut through the graph.
  for (let pass = 0; pass < nodes.length; pass += 1) {
    let moved = false;
    for (const n of nodes) {
      const parents = ins.get(n.id);
      const p = pos.get(n.id);
      if (!parents || parents.length < 2 || !p) continue;
      const minPrimary = Math.max(...parents.map((pid) => (pos.get(pid) ? primaryOf(pos.get(pid)!) : 0) + primary));
      if (minPrimary > primaryOf(p)) {
        setPrimary(p, minPrimary);
        moved = true;
      }
    }
    if (!moved) break;
  }

  let orphanCross = ORIGIN;
  for (const n of nodes) {
    if (!pos.has(n.id)) {
      pos.set(n.id, toPoint(direction, 0, orphanCross, primary));
      orphanCross += crossPitch;
    }
  }

  return nodes.map((n) => ({
    ...n,
    position: pos.get(n.id) ?? n.position,
  }));
}
