/* SPDX-License-Identifier: AGPL-3.0-only */
import { useCallback, useMemo, useRef, type RefObject } from 'react';
import type { UnifiedAutomationDesignerHandle } from '../../../components/workflow/UnifiedAutomationDesigner';
import { useRegisterAiEditorSession } from '../../../components/ai/aiAssistantContext';
import { useLatestRef } from '../../../hooks/useLatestRef';

export function useWorkflowEditorAiSession({
  automationConfigJson,
  setAutomationConfigJson,
  definitionId,
  definitionName,
  workflowType,
  designerRef,
  onCanvasReplace,
}: {
  automationConfigJson: string;
  setAutomationConfigJson: (json: string) => void;
  definitionId: string | null;
  definitionName: string;
  workflowType: string;
  designerRef: RefObject<UnifiedAutomationDesignerHandle | null>;
  onCanvasReplace: () => void;
}) {
  const automationConfigJsonRef = useLatestRef(automationConfigJson);
  const definitionNameRef = useLatestRef(definitionName);
  const workflowTypeRef = useLatestRef(workflowType);
  const definitionIdRef = useLatestRef(definitionId);
  const undoAutomationJsonRef = useRef<string | null>(null);

  const readLiveAutomationJson = useCallback(() => {
    const current = automationConfigJsonRef.current;
    try {
      JSON.parse(current || '{}');
    } catch {
      return current;
    }
    const flushed = designerRef.current?.flush() ?? null;
    return flushed ? JSON.stringify(flushed, null, 2) : current;
  }, [automationConfigJsonRef, designerRef]);

  const editorSession = useMemo(() => ({
    kind: 'workflow_editor' as const,
    getSnapshot: () => ({
      kind: 'workflow_editor' as const,
      json: readLiveAutomationJson(),
      workflowType: workflowTypeRef.current,
      definitionName: definitionNameRef.current,
      ...(definitionIdRef.current ? { definitionId: definitionIdRef.current } : {}),
    }),
    apply: (cfg: Record<string, unknown>) => {
      undoAutomationJsonRef.current = readLiveAutomationJson();
      setAutomationConfigJson(JSON.stringify(cfg, null, 2));
      onCanvasReplace();
    },
    undo: () => {
      const previous = undoAutomationJsonRef.current;
      if (previous == null) return false;
      undoAutomationJsonRef.current = null;
      setAutomationConfigJson(previous);
      onCanvasReplace();
      return true;
    },
  }), [definitionIdRef, definitionNameRef, onCanvasReplace, readLiveAutomationJson, setAutomationConfigJson, workflowTypeRef]);

  useRegisterAiEditorSession(editorSession);
}
