/* SPDX-License-Identifier: AGPL-3.0-only */
import { createContext, useContext, useEffect } from 'react';
import type { AiConversationContext, AiEditorKind, AiEditorSnapshot } from '../../api/client';
import { useLatestRef } from '../../hooks/useLatestRef';

export interface AiDraftRequest {
  id: number;
  text: string;
}

export interface AiEditorSession {
  kind: AiEditorKind;
  getSnapshot: () => AiEditorSnapshot;
  apply: (config: Record<string, unknown>) => void;
  undo: () => boolean;
}

export interface AiAssistantContextValue {
  setPageContext: (ctx: AiConversationContext | undefined) => void;
  setEditorSession: (session: AiEditorSession | undefined) => void;
  assistantAvailable: boolean;
  openWithDraft: (text: string) => void;
}

export const AiAssistantContext = createContext<AiAssistantContextValue | null>(null);

export function useRegisterAiEditorSession(session: AiEditorSession | undefined) {
  const ctx = useContext(AiAssistantContext);
  const sessionRef = useLatestRef(session);

  useEffect(() => {
    if (!ctx) return;
    const current = sessionRef.current;
    if (!current) {
      ctx.setEditorSession(undefined);
      return;
    }
    ctx.setEditorSession({
      kind: current.kind,
      getSnapshot: () => sessionRef.current?.getSnapshot() ?? current.getSnapshot(),
      apply: (config) => sessionRef.current?.apply(config),
      undo: () => sessionRef.current?.undo() ?? false,
    });
    return () => ctx.setEditorSession(undefined);
  }, [ctx, session, sessionRef]);
}

/** @deprecated Use useRegisterAiEditorSession so the assistant can also read the live JSON. */
export function useRegisterAiAutomationApply(
  handler: ((config: Record<string, unknown>) => void) | undefined,
) {
  const ctx = useContext(AiAssistantContext);
  useEffect(() => {
    if (!ctx) return;
    if (!handler) {
      ctx.setEditorSession(undefined);
      return;
    }
    ctx.setEditorSession({
      kind: 'catalog_task',
      getSnapshot: () => ({ kind: 'catalog_task', json: '{}' }),
      apply: handler,
      undo: () => false,
    });
    return () => ctx.setEditorSession(undefined);
  }, [ctx, handler]);
}

export function useAiAssistant() {
  return useContext(AiAssistantContext);
}

export function useSetAiContext(context: AiConversationContext | undefined) {
  const ctx = useContext(AiAssistantContext);
  const contextKey = context
    ? `${context.incidentId ?? ''}:${context.catalogTaskId ?? ''}:${context.serviceItemId ?? ''}`
    : '';
  const contextRef = useLatestRef(context);

  useEffect(() => {
    if (!ctx) return;
    ctx.setPageContext(contextRef.current);
    return () => ctx.setPageContext(undefined);
  }, [ctx, contextKey, contextRef]);
}
