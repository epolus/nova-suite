/* SPDX-License-Identifier: AGPL-3.0-only */
import { Handle, Position, type NodeProps } from '@xyflow/react';

export type CiGraphNodeData = {
  label: string;
  className?: string;
  status?: string;
  isRoot?: boolean;
  expanded?: boolean;
  canExpand?: boolean;
  incidentCount?: number;
  changeCount?: number;
  alert?: boolean;
  expandLabel: string;
  collapseLabel: string;
  onToggleExpand?: () => void;
};

export default function CiGraphNode({ data }: NodeProps) {
  const node = data as CiGraphNodeData;
  return (
    <div
      className={`min-w-[160px] rounded-lg border bg-white px-3 py-2 shadow-sm ${
        node.isRoot ? 'border-indigo-500 ring-2 ring-indigo-100' : node.alert ? 'border-red-400' : 'border-gray-200'
      }`}
    >
      <Handle type="target" position={Position.Left} className="!bg-gray-400" />
      <div className="text-sm font-semibold text-gray-900">{node.label}</div>
      <div className="mt-0.5 text-[11px] text-gray-500">
        {[node.className, node.status].filter(Boolean).join(' · ')}
      </div>
      {(node.incidentCount || node.changeCount) ? (
        <div className="mt-1 flex gap-1">
          {node.incidentCount ? (
            <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${node.alert ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-700'}`}>
              INC {node.incidentCount}
            </span>
          ) : null}
          {node.changeCount ? (
            <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-medium text-sky-700">
              CHG {node.changeCount}
            </span>
          ) : null}
        </div>
      ) : null}
      {node.canExpand && node.onToggleExpand ? (
        <button
          type="button"
          className="mt-2 text-[11px] font-medium text-primary hover:underline"
          onClick={(event) => {
            event.stopPropagation();
            node.onToggleExpand?.();
          }}
        >
          {node.expanded ? node.collapseLabel : node.expandLabel}
        </button>
      ) : null}
      <Handle type="source" position={Position.Right} className="!bg-gray-400" />
    </div>
  );
}
