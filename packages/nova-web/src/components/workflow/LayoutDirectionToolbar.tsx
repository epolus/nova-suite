/* SPDX-License-Identifier: AGPL-3.0-only */
import { createPortal } from 'react-dom';
import { useTranslations } from 'use-intl';
import {
  getStoreEdges,
  getStoreNodes,
  setStoreNodes,
  useStore,
  useWorkflowBuilderActions,
  type WorkflowBuilderNode,
} from '@workflowbuilder/sdk';
import { autoLayoutBuilderGraph } from './unifiedAutomationDesigner.layout';
import { fromSdkEdges, fromSdkNodes } from './sdk/adapter';

type Props = {
  slotEl: HTMLElement | null;
  disabled: boolean;
  buttonClassName: string;
  /** Chrome-aware center/fit after positions update (e.g. Center toolbar action). */
  onLayoutApplied?: () => void;
};

/** Toolbar control for SDK layout direction (TopBar is hidden). Renders into a host slot. */
export default function LayoutDirectionToolbar({
  slotEl,
  disabled,
  buttonClassName,
  onLayoutApplied,
}: Props) {
  const t = useTranslations('components.unifiedAutomationDesigner');
  const { setLayoutDirection } = useWorkflowBuilderActions();
  const layoutDirection = useStore((s) => s.layoutDirection) as 'RIGHT' | 'DOWN';

  if (!slotEl) return null;

  const onToggle = () => {
    const next = layoutDirection === 'RIGHT' ? 'DOWN' : 'RIGHT';
    setLayoutDirection(next);
    // Store nodes use SDK shape (`data.type` / `properties.label`), not builder
    // `data.nodeType` — convert before layout or start is missed and positions stay put.
    const sdkNodes = getStoreNodes() as WorkflowBuilderNode[];
    const laid = autoLayoutBuilderGraph(
      fromSdkNodes(sdkNodes),
      fromSdkEdges(getStoreEdges()),
      next,
    );
    const byId = new Map(laid.map((n) => [n.id, n.position]));
    setStoreNodes(
      sdkNodes.map((n) => ({
        ...n,
        position: byId.get(n.id) ?? n.position,
      })),
    );
    // Defer until React Flow has committed the new positions.
    window.setTimeout(() => onLayoutApplied?.(), 50);
  };

  return createPortal(
    <button
      type="button"
      disabled={disabled}
      title={t('toggleLayoutDirection')}
      onClick={onToggle}
      className={buttonClassName}
    >
      {layoutDirection === 'RIGHT' ? t('layoutHorizontal') : t('layoutVertical')}
    </button>,
    slotEl,
  );
}
