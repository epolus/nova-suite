/* SPDX-License-Identifier: AGPL-3.0-only */
import type { PoolClient } from 'pg';
import { config } from '../config';
import { enrichCatalogAssistantReply, enrichKnowledgeAssistantReply, validateAutomationConfig } from '@nova-suite/shared';
import { getLlmProvider } from './providers';
import { buildSystemPrompt } from './prompts';
import {
  acceptRecoveredAutomation,
  looksLikeEditorEditRequest,
  repairEditorAutomation,
  afterSuccessStateId,
  userAskedToCreateCi,
} from './automation-repair';
import {
  extractStateMachineFromTexts,
  extractValidStateMachineFromTexts,
  type AiEditorSnapshot,
} from './editor-snapshot';
import { getToolsForPersona } from './tools/definitions';
import { executeTool } from './tools/executor';
import { enrichChatResultWithEmbeddedToolCalls, isLikelyRawToolOutput } from './tool-call-parse';
import type {
  AiChatMessage,
  AiConversationContext,
  AiPendingActionSummary,
  AiPersona,
} from './types';

export interface RunChatTurnParams {
  client?: PoolClient;
  /** Short-lived tenant-scoped DB callback so connections are never held across slow LLM calls. */
  withClient?: <T>(fn: (client: PoolClient) => Promise<T>) => Promise<T>;
  conversationId: string;
  userId: string;
  tenantId: string;
  persona: AiPersona;
  context?: AiConversationContext;
  editor?: AiEditorSnapshot;
  userMessage: string;
  onToken?: (chunk: string) => void;
}

export interface RunChatTurnResult {
  assistantContent: string;
  pendingActions: AiPendingActionSummary[];
  usage?: { promptTokens?: number; completionTokens?: number };
}

export function collectTurnRecoveryTexts(messages: AiChatMessage[], assistantContent: string): string[] {
  const texts: string[] = [];
  let lastUser = -1;
  for (let i = 0; i < messages.length; i += 1) {
    if (messages[i]?.role === 'user') lastUser = i;
  }
  for (let i = lastUser + 1; i < messages.length; i += 1) {
    const message = messages[i];
    if (!message || message.role === 'system' || message.role === 'user') continue;
    if (message.content) texts.push(message.content);
    for (const toolCall of message.tool_calls ?? []) {
      texts.push(JSON.stringify(toolCall.arguments));
      const config = toolCall.arguments.automation_config;
      if (typeof config === 'string') texts.push(config);
      else if (config && typeof config === 'object') texts.push(JSON.stringify(config));
    }
  }
  if (assistantContent) texts.push(assistantContent);
  return texts;
}

export const RECENT_CHAT_HISTORY_SQL = `SELECT role, content
     FROM (
       SELECT role, content, created_at
       FROM ai_messages
       WHERE conversation_id = $1 AND role IN ('user', 'assistant')
       ORDER BY created_at DESC
       LIMIT 40
     ) recent
     ORDER BY created_at ASC`;

async function loadHistory(client: PoolClient, conversationId: string): Promise<AiChatMessage[]> {
  const res = await client.query(RECENT_CHAT_HISTORY_SQL, [conversationId]);
  return res.rows.map((row: { role: string; content: string }) => ({
    role: row.role as 'user' | 'assistant',
    content: row.content ?? '',
  }));
}

async function storeMessage(
  client: PoolClient,
  conversationId: string,
  role: string,
  content: string,
  toolCalls?: unknown,
): Promise<void> {
  await client.query(
    `INSERT INTO ai_messages (conversation_id, role, content, tool_calls)
     VALUES ($1, $2, $3, $4::jsonb)`,
    [conversationId, role, content, toolCalls ? JSON.stringify(toolCalls) : null],
  );
}

async function storePendingAction(
  client: PoolClient,
  conversationId: string,
  actionType: string,
  payload: Record<string, unknown>,
  validationErrors?: string[],
): Promise<AiPendingActionSummary> {
  const ttlMin = config.ai.pendingActionTtlMinutes;
  const res = await client.query(
    `INSERT INTO ai_pending_actions (conversation_id, action_type, payload, validation_errors, expires_at)
     VALUES ($1, $2, $3::jsonb, $4::jsonb, now() + ($5::text || ' minutes')::interval)
     RETURNING id, action_type, payload, validation_errors, expires_at`,
    [
      conversationId,
      actionType,
      JSON.stringify(payload),
      validationErrors?.length ? JSON.stringify(validationErrors) : null,
      String(ttlMin),
    ],
  );
  const row = res.rows[0];
  return {
    id: row.id,
    action_type: row.action_type,
    payload: row.payload,
    validation_errors: row.validation_errors ?? undefined,
    expires_at: row.expires_at,
  };
}

function finalizeAssistantReply(content: string, messages: AiChatMessage[]): string {
  return enrichKnowledgeAssistantReply(enrichCatalogAssistantReply(content, messages), messages);
}

const CATALOG_REPLY_INSTRUCTION =
  'Answer in plain language. For each catalog item, include its path exactly as returned (starts with /catalog/). Never use raw UUIDs alone, external URLs (https://), or manual browse/search steps.';

const AGENT_REPLY_INSTRUCTION =
  'Answer in plain language using the incident data already loaded. If you proposed editor JSON, explain the change without pasting the full JSON. Never output JSON or tool syntax, and never ask the user for an incident id.';

/** Put prefetched incident data in the system prompt so providers never see an unsigned tool call. */
export function applyPrefetchedIncidentContext(messages: AiChatMessage[], incidentContext: string): void {
  const block = `Incident context already loaded:\n${incidentContext}`;
  const system = messages.find((message) => message.role === 'system');
  if (system) {
    system.content = `${system.content}\n\n${block}`.trim();
    return;
  }
  messages.push({ role: 'user', content: block });
}

async function prefetchIncidentContext(
  messages: AiChatMessage[],
  ctx: {
    client: PoolClient;
    userId: string;
    tenantId: string;
    persona: AiPersona;
    context?: AiConversationContext;
  },
): Promise<void> {
  const incidentId = ctx.context?.incidentId;
  if (ctx.persona !== 'agent' || !incidentId) return;

  const toolResult = await executeTool(
    {
      client: ctx.client,
      userId: ctx.userId,
      tenantId: ctx.tenantId,
      persona: ctx.persona,
      conversationContext: ctx.context,
    },
    'get_incident_context',
    { incident_id: incidentId },
  );

  applyPrefetchedIncidentContext(messages, toolResult.content);
}

function replyRecoveryInstruction(persona: AiPersona): string {
  return persona === 'ess'
    ? `Do not output JSON or tool syntax. ${CATALOG_REPLY_INSTRUCTION}`
    : `Do not output JSON or tool syntax. ${AGENT_REPLY_INSTRUCTION}`;
}

export async function runChatTurn(params: RunChatTurnParams): Promise<RunChatTurnResult> {
  const { client, withClient, conversationId, userId, tenantId, persona, context, editor, userMessage, onToken } = params;
  const runWithDb = <T>(fn: (dbClient: PoolClient) => Promise<T>): Promise<T> => {
    if (withClient) return withClient(fn);
    if (!client) throw new Error('runChatTurn requires either client or withClient');
    return fn(client);
  };

  const provider = getLlmProvider();
  const tools = getToolsForPersona(persona);

  const messages: AiChatMessage[] = await runWithDb(async (dbClient) => {
    await storeMessage(dbClient, conversationId, 'user', userMessage);
    const msgs: AiChatMessage[] = [
      { role: 'system', content: buildSystemPrompt(persona, context, editor) },
      ...(await loadHistory(dbClient, conversationId)),
    ];
    await prefetchIncidentContext(msgs, { client: dbClient, userId, tenantId, persona, context });
    return msgs;
  });

  const pendingActions: AiPendingActionSummary[] = [];
  const totalUsage = { promptTokens: 0, completionTokens: 0 };
  let assistantContent = '';
  const allowedToolNames = new Set(tools.map((t) => t.name));

  for (let round = 0; round < config.ai.maxToolRounds; round++) {
    let result = enrichChatResultWithEmbeddedToolCalls(
      await provider.chat(messages, tools),
      tools,
      context,
    );
    if (result.usage?.promptTokens) totalUsage.promptTokens += result.usage.promptTokens;
    if (result.usage?.completionTokens) totalUsage.completionTokens += result.usage.completionTokens;

    if (!result.toolCalls.length) {
      if (isLikelyRawToolOutput(result.content, allowedToolNames)) {
        result = enrichChatResultWithEmbeddedToolCalls(result, tools, context);
      }
    }

    if (!result.toolCalls.length) {
      if (isLikelyRawToolOutput(result.content, allowedToolNames)) {
        messages.push({ role: 'assistant', content: result.content });
        messages.push({
          role: 'user',
          content: replyRecoveryInstruction(persona),
        });
        const recovered = await provider.chat(messages, []);
        assistantContent = finalizeAssistantReply(recovered.content, messages);
        if (onToken && assistantContent) onToken(assistantContent);
        await runWithDb((dbClient) => storeMessage(dbClient, conversationId, 'assistant', assistantContent));
        break;
      }

      assistantContent = finalizeAssistantReply(result.content, messages);
      if (onToken && assistantContent) {
        for (const ch of assistantContent.match(/.{1,24}/gs) ?? [assistantContent]) {
          onToken(ch);
        }
      }
      await runWithDb((dbClient) => storeMessage(dbClient, conversationId, 'assistant', assistantContent));
      break;
    }

    messages.push({
      role: 'assistant',
      content: result.content || '',
      tool_calls: result.toolCalls,
      thoughtSignature: result.thoughtSignature,
    });

    await runWithDb(async (dbClient) => {
      await storeMessage(
        dbClient,
        conversationId,
        'assistant',
        result.content || '',
        result.toolCalls.map((tc) => ({ id: tc.id, name: tc.name, arguments: tc.arguments })),
      );

      for (const tc of result.toolCalls) {
        const toolResult = await executeTool(
          { client: dbClient, userId, tenantId, persona, conversationContext: context },
          tc.name,
          tc.arguments,
        );
        messages.push({
          role: 'tool',
          content: toolResult.content,
          tool_call_id: tc.id,
          name: tc.name,
        });
        await storeMessage(dbClient, conversationId, 'tool', toolResult.content, {
          tool_call_id: tc.id,
          name: tc.name,
        });

        if (toolResult.propose) {
          pendingActions.push(
            await storePendingAction(
              dbClient,
              conversationId,
              toolResult.propose.action_type,
              toolResult.propose.payload,
              toolResult.propose.validation_errors,
            ),
          );
        }
      }
    });

    if (round === config.ai.maxToolRounds - 1) {
      let final = await provider.chat(messages, []);
      if (isLikelyRawToolOutput(final.content, allowedToolNames) || !final.content.trim()) {
        messages.push({
          role: 'user',
          content:
            persona === 'ess'
              ? `Summarize the tool results above for the user. ${CATALOG_REPLY_INSTRUCTION} Do not output JSON or tool call syntax.`
              : `Summarize the tool results above for the user. ${AGENT_REPLY_INSTRUCTION} Do not output JSON or tool call syntax.`,
        });
        final = await provider.chat(messages, []);
      }
      assistantContent = finalizeAssistantReply(final.content, messages);
      if (onToken && assistantContent) onToken(assistantContent);
      await runWithDb((dbClient) => storeMessage(dbClient, conversationId, 'assistant', assistantContent));
    }
  }

  // After tool rounds, ensure we never return raw tool JSON to the client.
  if (
    assistantContent &&
    isLikelyRawToolOutput(assistantContent, allowedToolNames)
  ) {
    messages.push({
      role: 'user',
      content:
        persona === 'ess'
          ? `Reply to the user in plain language based on the information you already looked up. ${CATALOG_REPLY_INSTRUCTION} Do not output JSON.`
          : `Reply to the user in plain language based on the information you already looked up. ${AGENT_REPLY_INSTRUCTION} Do not output JSON.`,
    });
    const final = await provider.chat(messages, []);
    assistantContent = finalizeAssistantReply(final.content || assistantContent, messages);
    if (onToken && assistantContent) onToken(assistantContent);
  }

  const hasValidAutomation = () => pendingActions.some(
    (action) => action.action_type === 'propose_automation_config' && !(action.validation_errors?.length),
  );

  const storeAutomationProposal = async (automationConfig: Record<string, unknown>, summary: string) => {
    pendingActions.push(
      await runWithDb((dbClient) =>
        storePendingAction(dbClient, conversationId, 'propose_automation_config', {
          automation_config: automationConfig,
          summary,
          catalog_task_id: context?.catalogTaskId ?? null,
        }),
      ),
    );
  };

  if (editor && persona === 'agent' && !hasValidAutomation()) {
    const recoveryTexts = collectTurnRecoveryTexts(messages, assistantContent);
    const recovered = acceptRecoveredAutomation(
      extractValidStateMachineFromTexts(recoveryTexts) ?? extractStateMachineFromTexts(recoveryTexts),
      userMessage,
    );
    if (recovered) {
      await storeAutomationProposal(recovered, 'Recovered from assistant reply');
    }
  }

  const applyEditorRepair = async () => {
    if (!editor || persona !== 'agent' || hasValidAutomation()) return;
    const lastProposal = [...pendingActions]
      .reverse()
      .find((action) => action.action_type === 'propose_automation_config')
      ?.payload.automation_config;
    const repaired = repairEditorAutomation({
      editorJson: editor.json,
      userMessage,
      proposal: lastProposal ?? extractStateMachineFromTexts(collectTurnRecoveryTexts(messages, assistantContent)),
    });
    if (!repaired || validateAutomationConfig(repaired).length > 0) return;
    await storeAutomationProposal(repaired, 'Repaired automation from the open editor');
    if (userAskedToCreateCi(userMessage)) {
      const afterId = afterSuccessStateId(
        userMessage,
        typeof repaired.startAt === 'string' ? repaired.startAt : 'the previous step',
      );
      assistantContent = `Added a CI create step after ${afterId} succeeds. Save the workflow to keep this draft.`;
      await runWithDb((dbClient) => storeMessage(dbClient, conversationId, 'assistant', assistantContent));
    }
  };

  await applyEditorRepair();

  if (editor && persona === 'agent' && !hasValidAutomation() && looksLikeEditorEditRequest(userMessage)) {
    const invalidErrors = pendingActions
      .filter((action) => action.action_type === 'propose_automation_config')
      .flatMap((action) => action.validation_errors ?? []);
    messages.push({
      role: 'user',
      content: [
        'The automation change was not applied because the proposed JSON was invalid.',
        `Validation errors: ${invalidErrors.join('; ') || 'missing or unparsable automation_config'}.`,
        'Current editor JSON:',
        editor.json,
        'Call propose_automation_config with a complete valid state_machine object based on the current editor JSON.',
        'Keep every existing state. Pass automation_config as a JSON object.',
        'Do not ask the user to save or publish yet.',
      ].join('\n'),
    });
    const retry = enrichChatResultWithEmbeddedToolCalls(
      await provider.chat(messages, tools),
      tools,
      context,
    );
    if (retry.usage?.promptTokens) totalUsage.promptTokens += retry.usage.promptTokens;
    if (retry.usage?.completionTokens) totalUsage.completionTokens += retry.usage.completionTokens;
    if (retry.toolCalls.length) {
      messages.push({
        role: 'assistant',
        content: retry.content || '',
        tool_calls: retry.toolCalls,
        thoughtSignature: retry.thoughtSignature,
      });
      await runWithDb(async (dbClient) => {
        await storeMessage(
          dbClient,
          conversationId,
          'assistant',
          retry.content || '',
          retry.toolCalls.map((tc) => ({ id: tc.id, name: tc.name, arguments: tc.arguments })),
        );
        for (const tc of retry.toolCalls) {
          const toolResult = await executeTool(
            { client: dbClient, userId, tenantId, persona, conversationContext: context },
            tc.name,
            tc.arguments,
          );
          messages.push({
            role: 'tool',
            content: toolResult.content,
            tool_call_id: tc.id,
            name: tc.name,
          });
          await storeMessage(dbClient, conversationId, 'tool', toolResult.content, {
            tool_call_id: tc.id,
            name: tc.name,
          });
          if (toolResult.propose) {
            pendingActions.push(
              await storePendingAction(
                dbClient,
                conversationId,
                toolResult.propose.action_type,
                toolResult.propose.payload,
                toolResult.propose.validation_errors,
              ),
            );
          }
        }
      });
    } else if (retry.content.trim()) {
      assistantContent = finalizeAssistantReply(retry.content, messages);
    }

    if (!hasValidAutomation()) {
      const recovered = acceptRecoveredAutomation(
        extractValidStateMachineFromTexts(collectTurnRecoveryTexts(messages, assistantContent))
          ?? extractStateMachineFromTexts(collectTurnRecoveryTexts(messages, assistantContent)),
        userMessage,
      );
      if (recovered) await storeAutomationProposal(recovered, 'Recovered after automation retry');
    }
  }

  await applyEditorRepair();

  return { assistantContent, pendingActions, usage: totalUsage };
}
