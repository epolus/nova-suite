/* SPDX-License-Identifier: AGPL-3.0-only */
import { config } from '../../config';
import type { AiChatMessage, AiChatResult, AiToolCall, AiToolDefinition } from '../types';
import { friendlyLlmError } from '../llm-errors';
import type { LlmProvider } from './types';

const SKIP_THOUGHT_SIGNATURE = 'skip_thought_signature_validator';

type GeminiPart = {
  text?: string;
  thought?: boolean;
  thoughtSignature?: string;
  functionCall?: { id?: string; name?: string; args?: Record<string, unknown> };
  functionResponse?: { id?: string; name?: string; response?: Record<string, unknown> };
};

type GeminiContent = {
  role: 'user' | 'model';
  parts: GeminiPart[];
};

type GeminiGenerateResponse = {
  candidates?: Array<{
    content?: { parts?: GeminiPart[] };
    finishReason?: string;
  }>;
  promptFeedback?: { blockReason?: string };
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
  };
  error?: { message?: string; status?: string; code?: number };
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** Gemini rejects object schemas that omit `properties`, including open JSON blobs. */
export function sanitizeGeminiJsonSchema(schema: unknown): Record<string, unknown> {
  if (!isPlainObject(schema)) {
    return { type: 'object', properties: {} };
  }

  const out: Record<string, unknown> = { ...schema };
  const type = out.type;

  if (type === 'object' || (!type && isPlainObject(out.properties))) {
    const properties = isPlainObject(out.properties) ? { ...out.properties } : {};
    for (const [key, value] of Object.entries(properties)) {
      properties[key] = isPlainObject(value) ? sanitizeGeminiJsonSchema(value) : value;
    }
    out.properties = properties;
    if (out.additionalProperties === undefined && Object.keys(properties).length === 0) {
      out.additionalProperties = true;
    }
  }

  if (isPlainObject(out.items)) {
    out.items = sanitizeGeminiJsonSchema(out.items);
  } else if (Array.isArray(out.items)) {
    out.items = out.items.map((item) => (isPlainObject(item) ? sanitizeGeminiJsonSchema(item) : item));
  }

  return out;
}

function toolResponseObject(content: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(content) as unknown;
    if (isPlainObject(parsed)) return parsed;
    return { result: parsed };
  } catch {
    return { result: content };
  }
}

function functionCallPart(call: AiToolCall): GeminiPart {
  const part: GeminiPart = {
    functionCall: {
      id: call.id,
      name: call.name,
      args: call.arguments,
    },
  };
  part.thoughtSignature = call.thoughtSignature || SKIP_THOUGHT_SIGNATURE;
  return part;
}

function functionResponsePart(message: AiChatMessage): GeminiPart {
  return {
    functionResponse: {
      id: message.tool_call_id,
      name: message.name,
      response: toolResponseObject(message.content),
    },
  };
}

export function toGeminiContents(messages: AiChatMessage[]): {
  systemInstruction?: { parts: Array<{ text: string }> };
  contents: GeminiContent[];
} {
  const systemTexts = messages
    .filter((message) => message.role === 'system' && message.content.trim())
    .map((message) => message.content.trim());

  const contents: GeminiContent[] = [];
  for (let i = 0; i < messages.length; i += 1) {
    const message = messages[i];
    if (!message || message.role === 'system') continue;

    if (message.role === 'user') {
      contents.push({ role: 'user', parts: [{ text: message.content }] });
      continue;
    }

    if (message.role === 'assistant') {
      const parts: GeminiPart[] = [];
      if (message.content) {
        const textPart: GeminiPart = { text: message.content };
        if (message.thoughtSignature && !message.tool_calls?.length) {
          textPart.thoughtSignature = message.thoughtSignature;
        }
        parts.push(textPart);
      }
      for (const call of message.tool_calls ?? []) {
        parts.push(functionCallPart(call));
      }
      if (!parts.length) parts.push({ text: '' });
      contents.push({ role: 'model', parts });

      const responses: GeminiPart[] = [];
      while (messages[i + 1]?.role === 'tool') {
        i += 1;
        const toolMessage = messages[i];
        if (toolMessage) responses.push(functionResponsePart(toolMessage));
      }
      if (responses.length) {
        contents.push({ role: 'user', parts: responses });
      }
      continue;
    }

    contents.push({ role: 'user', parts: [functionResponsePart(message)] });
  }

  return {
    systemInstruction: systemTexts.length
      ? { parts: systemTexts.map((text) => ({ text })) }
      : undefined,
    contents,
  };
}

export function toGeminiTools(tools?: AiToolDefinition[]) {
  if (!tools?.length) return undefined;
  return [{
    functionDeclarations: tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      parametersJsonSchema: sanitizeGeminiJsonSchema(tool.parameters),
    })),
  }];
}

export function parseGeminiResult(data: GeminiGenerateResponse): AiChatResult {
  if (data.promptFeedback?.blockReason) {
    throw new Error('The assistant could not complete your request right now. Please try again later.');
  }

  const parts = data.candidates?.[0]?.content?.parts ?? [];
  const textParts: string[] = [];
  const toolCalls: AiToolCall[] = [];
  let thoughtSignature: string | undefined;

  for (const [index, part] of parts.entries()) {
    if (part.thought) continue;
    if (part.functionCall?.name) {
      toolCalls.push({
        id: part.functionCall.id || `gemini_call_${index}_${part.functionCall.name}`,
        name: part.functionCall.name,
        arguments: isPlainObject(part.functionCall.args) ? part.functionCall.args : {},
        thoughtSignature: part.thoughtSignature,
      });
      continue;
    }
    if (typeof part.text === 'string' && part.text) {
      textParts.push(part.text);
    }
    if (part.thoughtSignature) thoughtSignature = part.thoughtSignature;
  }

  return {
    content: textParts.join('').trim(),
    toolCalls,
    thoughtSignature: toolCalls.length ? undefined : thoughtSignature,
    usage: {
      promptTokens: data.usageMetadata?.promptTokenCount,
      completionTokens: data.usageMetadata?.candidatesTokenCount,
    },
  };
}

export function buildGeminiRequest(
  messages: AiChatMessage[],
  tools?: AiToolDefinition[],
): Record<string, unknown> {
  const { systemInstruction, contents } = toGeminiContents(messages);
  const body: Record<string, unknown> = {
    contents,
    generationConfig: { temperature: 0.2 },
  };
  if (systemInstruction) body.systemInstruction = systemInstruction;
  const geminiTools = toGeminiTools(tools);
  if (geminiTools) body.tools = geminiTools;
  return body;
}

function normalizeModelId(model: string): string {
  return model.replace(/^models\//, '');
}

export class GeminiProvider implements LlmProvider {
  readonly name = 'gemini';
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly model: string;

  constructor(opts: { baseUrl: string; apiKey: string; model: string }) {
    this.baseUrl = opts.baseUrl.replace(/\/$/, '');
    this.apiKey = opts.apiKey;
    this.model = normalizeModelId(opts.model);
  }

  async chat(messages: AiChatMessage[], tools?: AiToolDefinition[]): Promise<AiChatResult> {
    const res = await fetch(
      `${this.baseUrl}/models/${encodeURIComponent(this.model)}:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': this.apiKey,
        },
        body: JSON.stringify(buildGeminiRequest(messages, tools)),
      },
    );
    if (!res.ok) {
      const body = await res.text();
      throw new Error(friendlyLlmError(res.status, body));
    }
    const data = (await res.json()) as GeminiGenerateResponse;
    return parseGeminiResult(data);
  }
}

export function createGeminiProvider(): LlmProvider {
  const { apiKey, baseUrl, model } = config.ai.gemini;
  if (!apiKey) throw new Error('GEMINI_API_KEY is not configured');
  return new GeminiProvider({ baseUrl, apiKey, model });
}
