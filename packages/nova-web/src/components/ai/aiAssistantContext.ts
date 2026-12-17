/* SPDX-License-Identifier: AGPL-3.0-only */
import { createContext, useContext, useEffect } from 'react';
import type { AiConversationContext } from '../../api/client';
import { useLatestRef } from '../../hooks/useLatestRef';

export interface AiDraftRequest {
  id: number;
  text: string;
}

export interface AiAssistantContextValue {
  setPageContext: (ctx: AiConversationContext | undefined) => void;
  setApplyAutomation: (handler: ((config: Record<string, unknown>) => void) | undefined) => void;
  assistantAvailable: boolean;
  openWithDraft: (text: string) => void;
}

export const AiAssistantContext = createContext<AiAssistantContextValue | null>(null);

export function useRegisterAiAutomationApply(
  handler: ((config: Record<string, unknown>) => void) | undefined,
) {
  const ctx = useContext(AiAssistantContext);
  useEffect(() => {
    if (!ctx) return;
    ctx.setApplyAutomation(handler);
    return () => ctx.setApplyAutomation(undefined);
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
