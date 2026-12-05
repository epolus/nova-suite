/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import type { Edge, Node } from '@xyflow/react';
import { autoLayoutBuilderGraph } from './unifiedAutomationDesigner.layout';
import type { UnifiedBuilderNodeData } from './unifiedAutomationDesigner.internals';

function node(id: string, nodeType = id): Node<UnifiedBuilderNodeData> {
  return {
    id,
    position: { x: 0, y: 0 },
    data: { label: id, nodeType: nodeType as UnifiedBuilderNodeData['nodeType'] },
  };
}

function edge(source: string, target: string, label?: string): Edge {
  return { id: `${source}->${target}:${label ?? ''}`, source, target, label };
}

function sampleGraph() {
  const nodes = [
    node('start', 'start'),
    node('approve', 'action.approval'),
    node('end_rejected', 'end'),
    node('task', 'action.task'),
    node('if', 'decision.advanced'),
    node('email_true', 'action.notification'),
    node('task_true', 'action.task'),
    node('email_false', 'action.notification'),
    node('task_false', 'action.task'),
    node('end_success', 'end'),
  ];
  const edges = [
    edge('start', 'approve'),
    edge('approve', 'task', 'approved'),
    edge('approve', 'end_rejected', 'rejected'),
    edge('task', 'if', 'success'),
    edge('if', 'email_true', 'true'),
    edge('if', 'email_false', 'false'),
    edge('email_true', 'task_true', 'success'),
    edge('task_true', 'end_success', 'success'),
    edge('email_false', 'task_false', 'success'),
    edge('task_false', 'end_success', 'success'),
  ];
  return { nodes, edges };
}

describe('autoLayoutBuilderGraph', () => {
  it('keeps the happy path flat and stacks the reject / false branches below (RIGHT)', () => {
    const { nodes, edges } = sampleGraph();
    const laid = autoLayoutBuilderGraph(nodes, edges, 'RIGHT');
    const at = (id: string) => {
      const p = laid.find((n) => n.id === id)?.position;
      if (!p) throw new Error(`missing ${id}`);
      return p;
    };

    // Main spine shares one y.
    expect(at('start').y).toBe(at('approve').y);
    expect(at('approve').y).toBe(at('task').y);
    expect(at('task').y).toBe(at('if').y);
    expect(at('if').y).toBe(at('email_true').y);
    expect(at('email_true').y).toBe(at('task_true').y);

    // Alternate branches sit below the spine.
    expect(at('end_rejected').y).toBeGreaterThan(at('approve').y);
    expect(at('email_false').y).toBeGreaterThan(at('if').y);
    expect(at('task_false').y).toBe(at('email_false').y);

    // Left-to-right progression on the spine; join is to the right of both branch tips.
    expect(at('approve').x).toBeGreaterThan(at('start').x);
    expect(at('task').x).toBeGreaterThan(at('approve').x);
    expect(at('end_success').x).toBeGreaterThanOrEqual(at('task_true').x);
    expect(at('end_success').x).toBeGreaterThanOrEqual(at('task_false').x);
  });

  it('keeps the happy path on one x and stacks false branches to the side (DOWN)', () => {
    const { nodes, edges } = sampleGraph();
    const laid = autoLayoutBuilderGraph(nodes, edges, 'DOWN');
    const at = (id: string) => {
      const p = laid.find((n) => n.id === id)?.position;
      if (!p) throw new Error(`missing ${id}`);
      return p;
    };

    // Main spine shares one x.
    expect(at('start').x).toBe(at('approve').x);
    expect(at('approve').x).toBe(at('task').x);
    expect(at('if').x).toBe(at('email_true').x);

    // Alternate branches sit to the right of the spine.
    expect(at('end_rejected').x).toBeGreaterThan(at('approve').x);
    expect(at('email_false').x).toBeGreaterThan(at('if').x);

    // Top-to-bottom progression; join is below both branch tips.
    expect(at('approve').y).toBeGreaterThan(at('start').y);
    expect(at('task').y).toBeGreaterThan(at('approve').y);
    expect(at('end_success').y).toBeGreaterThanOrEqual(at('task_true').y);
    expect(at('end_success').y).toBeGreaterThanOrEqual(at('task_false').y);

    // Sibling branch nodes must not overlap horizontally (node width ~260).
    expect(at('email_false').x - at('email_true').x).toBeGreaterThanOrEqual(280);
  });

  it('lays out SDK-shaped store nodes (data.type / isStartNode) top-to-bottom', () => {
    // Mimic getStoreNodes() shape — without this, start is missed and positions stay put.
    const nodes = [
      {
        id: 'inset-s-1',
        position: { x: 80, y: 240 },
        data: {
          type: 'start',
          isStartNode: true,
          properties: { label: 'Start' },
        },
      },
      {
        id: 'activity-1',
        position: { x: 480, y: 240 },
        data: { type: 'activity', properties: { label: 'activity-1' } },
      },
      {
        id: 'end-success',
        position: { x: 880, y: 240 },
        data: { type: 'end', properties: { label: 'end-success' } },
      },
      {
        id: 'end-failure',
        position: { x: 880, y: 370 },
        data: { type: 'end', properties: { label: 'end-failure' } },
      },
    ] as unknown as Node<UnifiedBuilderNodeData>[];
    const edges = [
      edge('inset-s-1', 'activity-1'),
      edge('activity-1', 'end-success', 'success'),
      edge('activity-1', 'end-failure', 'failure'),
    ];

    const laid = autoLayoutBuilderGraph(nodes, edges, 'DOWN');
    const at = (id: string) => laid.find((n) => n.id === id)!.position;

    expect(at('inset-s-1').x).toBe(at('activity-1').x);
    expect(at('activity-1').y).toBeGreaterThan(at('inset-s-1').y);
    expect(at('end-success').y).toBeGreaterThan(at('activity-1').y);
    expect(at('end-failure').x).toBeGreaterThan(at('end-success').x);
    expect(at('end-failure').x - at('end-success').x).toBeGreaterThanOrEqual(280);
  });
});
