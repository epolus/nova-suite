/* SPDX-License-Identifier: AGPL-3.0-only */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ai, type AiConversationContext, type AiPersona } from '../../api/client';
import AiAssistantWidget from './AiAssistantWidget';
import { AiAssistantContext, type AiDraftRequest } from './aiAssistantContext';

export function AiAssistantProvider({
  persona,
  children,
}: {
  persona: AiPersona;
  children: ReactNode;
}) {
  const [pageContext, setPageContext] = useState<AiConversationContext | undefined>();
  const [applyAutomation, setApplyAutomation] = useState<
    ((config: Record<string, unknown>) => void) | undefined
  >();
  const [assistantAvailable, setAssistantAvailable] = useState(false);
  const [draftRequest, setDraftRequest] = useState<AiDraftRequest | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    ai.status()
      .then((status) => {
        const personaOk = persona === 'ess' ? status.ess_enabled : status.agent_enabled;
        setAssistantAvailable(status.enabled && status.provider_configured && personaOk);
      })
      .catch(() => setAssistantAvailable(false));
  }, [persona]);

  const openWithDraft = useCallback((text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    setDraftRequest({ id: Date.now(), text: trimmed });
    setOpen(true);
  }, []);

  const value = useMemo(
    () => ({
      setPageContext,
      setApplyAutomation,
      assistantAvailable,
      openWithDraft,
    }),
    [assistantAvailable, openWithDraft],
  );

  return (
    <AiAssistantContext.Provider value={value}>
      {children}
      <AiAssistantWidget
        persona={persona}
        context={pageContext}
        onApplyAutomation={applyAutomation}
        available={assistantAvailable}
        open={open}
        onOpenChange={setOpen}
        draftRequest={draftRequest}
      />
    </AiAssistantContext.Provider>
  );
}
