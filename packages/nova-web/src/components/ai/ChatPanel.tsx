/* SPDX-License-Identifier: AGPL-3.0-only */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  ai,
  capEditorJson,
  type AiChatMessageRow,
  type AiConversationContext,
  type AiPendingAction,
  type AiPersona,
} from '../../api/client';
import { useLocaleContext } from '../../context/LocaleContext';
import { useTranslations } from 'use-intl';
import { normalizeCatalogLinksInText } from '@nova-suite/shared';
import ActionConfirmCard from './ActionConfirmCard';
import type { AiDraftRequest, AiEditorSession } from './aiAssistantContext';
import { lastValidAutomationConfig, validAutomationConfigFromAction } from './automationApply';
import {
  clearStoredConversationId,
  readStoredConversationId,
  writeStoredConversationId,
} from './conversationStorage';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
}

interface ChatPanelProps {
  persona: AiPersona;
  context?: AiConversationContext;
  editorSession?: AiEditorSession;
  draftRequest?: AiDraftRequest | null;
  onClose: () => void;
}

const CATALOG_SEGMENT_RE = /(\/catalog\/[a-zA-Z0-9-]+(?:\s*\([^)]+\))?)/g;

function ChatMessageContent({
  content,
  linkClassName,
  catalogLinkLabel,
}: {
  content: string;
  linkClassName: string;
  catalogLinkLabel: string;
}) {
  const normalized = normalizeCatalogLinksInText(content);
  const parts = normalized.split(CATALOG_SEGMENT_RE);
  return (
    <>
      {parts.map((part, i) => {
        const named = part.match(/^(\/catalog\/[a-zA-Z0-9-]+)\s*\(([^)]+)\)$/);
        if (named?.[1] && named[2]) {
          return (
            <Link key={i} to={named[1]} className={linkClassName} onClick={(e) => e.stopPropagation()}>
              {named[2]}
            </Link>
          );
        }
        if (part.startsWith('/catalog/')) {
          return (
            <Link key={i} to={part} className={linkClassName} onClick={(e) => e.stopPropagation()}>
              {catalogLinkLabel}
            </Link>
          );
        }
        return <span key={i}>{part}</span>;
      })}
    </>
  );
}

function messagesFromHistory(rows: AiChatMessageRow[], greeting: string): ChatMessage[] {
  const restored = rows
    .filter((row) => row.content.trim())
    .map((row) => ({
      id: row.id,
      role: row.role,
      content: row.content,
    }));
  return restored.length > 0 ? restored : [{ id: 'greeting', role: 'assistant', content: greeting }];
}

export default function ChatPanel({ persona, context, editorSession, draftRequest, onClose }: ChatPanelProps) {
  const t = useTranslations('common.ai');
  const { locale } = useLocaleContext();
  const navigate = useNavigate();
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [pendingActions, setPendingActions] = useState<AiPendingAction[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [initError, setInitError] = useState('');
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [canUndoEditor, setCanUndoEditor] = useState(false);
  const [sessionNonce, setSessionNonce] = useState(0);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const appliedDraftId = useRef<number | null>(null);
  const contextRef = useRef(context);
  contextRef.current = context;
  const editorSessionRef = useRef(editorSession);
  editorSessionRef.current = editorSession;

  const greetingForPersona = useCallback(
    () => (persona === 'ess' ? t('greetingEss') : t('greetingAgent')),
    [persona, t],
  );

  useEffect(() => {
    if (!draftRequest || appliedDraftId.current === draftRequest.id) return;
    appliedDraftId.current = draftRequest.id;
    setInput(draftRequest.text);
    const focus = () => inputRef.current?.focus();
    focus();
    const timer = window.setTimeout(focus, 50);
    return () => window.clearTimeout(timer);
  }, [draftRequest]);

  const startConversation = useCallback(async (cancelled: () => boolean) => {
    const { conversation } = await ai.createConversation({
      persona,
      context: contextRef.current,
    });
    if (cancelled()) return;
    writeStoredConversationId(persona, conversation.id);
    setConversationId(conversation.id);
    setMessages([{ id: 'greeting', role: 'assistant', content: greetingForPersona() }]);
    setPendingActions([]);
    setCanUndoEditor(false);
  }, [greetingForPersona, persona]);

  useEffect(() => {
    let cancelled = false;
    setInitError('');
    setConversationId(null);
    (async () => {
      try {
        const storedId = readStoredConversationId(persona);
        if (storedId) {
          const restored = await ai.getConversationOrNull(storedId);
          if (cancelled) return;
          if (restored && restored.conversation.persona === persona) {
            setConversationId(restored.conversation.id);
            writeStoredConversationId(persona, restored.conversation.id);
            setMessages(messagesFromHistory(restored.messages, greetingForPersona()));
            setPendingActions(restored.pending_actions);
            return;
          }
          clearStoredConversationId(persona);
        }
        await startConversation(() => cancelled);
      } catch (err: unknown) {
        if (!cancelled) {
          setInitError(err instanceof Error ? err.message : t('initFailed'));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [persona, sessionNonce, greetingForPersona, startConversation, t]);

  useEffect(() => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === 'greeting' ? { ...m, content: greetingForPersona() } : m,
      ),
    );
  }, [locale, greetingForPersona]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, pendingActions, canUndoEditor]);

  const applyEditorProposal = useCallback(async (actions: AiPendingAction[], currentConversationId: string) => {
    const session = editorSessionRef.current;
    const config = lastValidAutomationConfig(actions);
    if (!session || !config) return actions;

    session.apply(config);
    setCanUndoEditor(true);
    setMessages((prev) => [
      ...prev,
      {
        id: `editor-${Date.now()}`,
        role: 'assistant',
        content: t('editorJsonUpdated'),
      },
    ]);

    const remaining: AiPendingAction[] = [];
    for (const action of actions) {
      if (action.action_type === 'propose_automation_config') {
        try {
          await ai.cancelAction(currentConversationId, action.id);
        } catch {
          // keep going even if dismiss fails
        }
      } else {
        remaining.push(action);
      }
    }
    return remaining;
  }, [t]);

  const send = useCallback(async () => {
    const text = input.trim();
    if (!text || !conversationId || loading) return;
    setInput('');
    setLoading(true);
    const userMsg: ChatMessage = { id: `u-${Date.now()}`, role: 'user', content: text };
    setMessages((prev) => [...prev, userMsg]);
    const assistantId = `a-${Date.now()}`;
    setMessages((prev) => [...prev, { id: assistantId, role: 'assistant', content: '' }]);

    const snapshot = editorSessionRef.current?.getSnapshot();
    const editor = snapshot
      ? { ...snapshot, json: capEditorJson(snapshot.json) }
      : undefined;

    try {
      await ai.sendMessageStream(conversationId, text, {
        context: contextRef.current,
        editor,
        onToken: (chunk) => {
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantId ? { ...m, content: m.content + chunk } : m)),
          );
        },
        onDone: ({ content, pending_actions }) => {
          if (content) {
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, content } : m)),
            );
          }
          void applyEditorProposal(pending_actions, conversationId).then((remaining) => {
            setPendingActions(remaining);
          });
        },
        onError: (message) => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId ? { ...m, content: m.content || message } : m,
            ),
          );
        },
      });
    } finally {
      setLoading(false);
    }
  }, [applyEditorProposal, conversationId, input, loading]);

  const handleConfirm = async (action: AiPendingAction, payload: Record<string, unknown>) => {
    if (!conversationId) return;
    setConfirmingId(action.id);
    try {
      const updated = { ...action, payload };
      const { result } = await ai.confirmAction(conversationId, action.id);
      setPendingActions((prev) => prev.filter((a) => a.id !== action.id));
      if (action.action_type === 'propose_create_incident' && result.path) {
        navigate(String(result.path));
        onClose();
      }
      if (action.action_type === 'propose_work_note') {
        setMessages((prev) => [
          ...prev,
          { id: `sys-${Date.now()}`, role: 'assistant', content: t('workNoteAdded') },
        ]);
      }
      void updated;
    } catch (err: unknown) {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          content: err instanceof Error ? err.message : t('actionFailed'),
        },
      ]);
    } finally {
      setConfirmingId(null);
    }
  };

  const handleDismiss = async (action: AiPendingAction) => {
    if (!conversationId) return;
    try {
      await ai.cancelAction(conversationId, action.id);
    } catch {
      // ignore
    }
    setPendingActions((prev) => prev.filter((a) => a.id !== action.id));
  };

  const handleNewChat = () => {
    if (loading) return;
    clearStoredConversationId(persona);
    setInitError('');
    setInput('');
    setSessionNonce((n) => n + 1);
  };

  const handleUndoEditor = () => {
    const undone = editorSessionRef.current?.undo() ?? false;
    if (!undone) return;
    setCanUndoEditor(false);
    setMessages((prev) => [
      ...prev,
      { id: `undo-${Date.now()}`, role: 'assistant', content: t('editorJsonUndone') },
    ]);
  };

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-xl border border-border bg-card shadow-2xl">
      <div className="flex items-center justify-between border-b border-border bg-muted px-4 py-3">
        <h2 className="text-sm font-semibold text-foreground">{t('title')}</h2>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleNewChat}
            disabled={loading}
            className="px-2 py-1 text-xs text-gray-500 hover:text-gray-800 rounded-sm disabled:opacity-50"
            aria-label={t('newChatAriaLabel')}
          >
            {t('newChat')}
          </button>
          <button type="button" onClick={onClose} className="p-1 text-gray-400 hover:text-gray-700 rounded-sm" aria-label={t('closeAriaLabel')}>
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3 min-h-0">
        {initError && <p className="text-sm text-red-600">{initError}</p>}
        {messages.map((m) => (
          <div
            key={m.id}
            className={`text-sm rounded-lg px-3 py-2 max-w-[90%] whitespace-pre-wrap ${
              m.role === 'user'
                ? 'ml-auto bg-primary text-primary-foreground'
                : 'mr-auto border border-border bg-muted text-foreground'
            }`}
          >
            {m.content ? (
              m.role === 'assistant' && persona === 'ess' ? (
                <ChatMessageContent
                  content={m.content}
                  linkClassName="text-primary underline font-medium hover:text-primary/80"
                  catalogLinkLabel={t('catalogOpenLink')}
                />
              ) : (
                m.content
              )
            ) : (
              loading && m.role === 'assistant' ? '…' : ''
            )}
          </div>
        ))}
        {canUndoEditor && (
          <button
            type="button"
            onClick={handleUndoEditor}
            className="text-xs font-medium text-primary hover:underline"
          >
            {t('undoEditorChange')}
          </button>
        )}
        {pendingActions.map((action) => (
          <ActionConfirmCard
            key={action.id}
            action={action}
            confirming={confirmingId === action.id}
            onConfirm={(payload) => handleConfirm(action, payload)}
            onDismiss={() => handleDismiss(action)}
            onApplyAutomation={
              editorSession
                ? (cfg) => {
                    editorSession.apply(cfg);
                    setCanUndoEditor(true);
                    handleDismiss(action);
                  }
                : undefined
            }
          />
        ))}
        <div ref={bottomRef} />
      </div>

      <div className="flex gap-2 border-t border-border p-3">
        <input
          ref={inputRef}
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
          disabled={!conversationId || !!initError}
          placeholder={t('placeholder')}
          className="flex-1 rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground outline-hidden focus:ring-2 focus:ring-ring"
        />
        <button
          type="button"
          onClick={() => void send()}
          disabled={!conversationId || loading || !!initError}
          className="px-4 py-2 rounded-lg text-sm font-medium text-white disabled:opacity-50"
          style={{ backgroundColor: 'var(--color-primary)' }}
        >
          {t('send')}
        </button>
      </div>
    </div>
  );
}
