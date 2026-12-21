/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import {
  buildGeminiRequest,
  parseGeminiResult,
  sanitizeGeminiJsonSchema,
  toGeminiContents,
} from './gemini';

describe('sanitizeGeminiJsonSchema', () => {
  it('adds properties to open object schemas used by automation proposals', () => {
    expect(sanitizeGeminiJsonSchema({
      type: 'object',
      properties: {
        automation_config: { type: 'object', description: 'Full replacement state_machine object' },
        summary: { type: 'string' },
      },
      required: ['automation_config'],
    })).toEqual({
      type: 'object',
      properties: {
        automation_config: {
          type: 'object',
          description: 'Full replacement state_machine object',
          properties: {},
          additionalProperties: true,
        },
        summary: { type: 'string' },
      },
      required: ['automation_config'],
    });
  });
});

describe('toGeminiContents', () => {
  it('maps system, user, and assistant turns and keeps thought signatures on function calls', () => {
    const mapped = toGeminiContents([
      { role: 'system', content: 'You are Nova.' },
      { role: 'user', content: 'Find a laptop' },
      {
        role: 'assistant',
        content: '',
        tool_calls: [{
          id: 'call_1',
          name: 'search_catalog',
          arguments: { query: 'laptop' },
          thoughtSignature: 'sig-abc',
        }],
      },
      {
        role: 'tool',
        name: 'search_catalog',
        tool_call_id: 'call_1',
        content: '{"items":[{"id":"1"}]}',
      },
    ]);

    expect(mapped.systemInstruction).toEqual({ parts: [{ text: 'You are Nova.' }] });
    expect(mapped.contents).toEqual([
      { role: 'user', parts: [{ text: 'Find a laptop' }] },
      {
        role: 'model',
        parts: [{
          functionCall: { id: 'call_1', name: 'search_catalog', args: { query: 'laptop' } },
          thoughtSignature: 'sig-abc',
        }],
      },
      {
        role: 'user',
        parts: [{
          functionResponse: {
            id: 'call_1',
            name: 'search_catalog',
            response: { items: [{ id: '1' }] },
          },
        }],
      },
    ]);
  });

  it('groups parallel tool results after all function calls', () => {
    const mapped = toGeminiContents([
      { role: 'user', content: 'Summarize INC-1' },
      {
        role: 'assistant',
        content: '',
        tool_calls: [
          { id: 'a', name: 'get_incident_context', arguments: {}, thoughtSignature: 'sig-1' },
          { id: 'b', name: 'suggest_kb_for_incident', arguments: {} },
        ],
      },
      { role: 'tool', name: 'get_incident_context', tool_call_id: 'a', content: '{"ok":true}' },
      { role: 'tool', name: 'suggest_kb_for_incident', tool_call_id: 'b', content: '["KB-1"]' },
    ]);

    expect(mapped.contents[1]?.parts).toHaveLength(2);
    expect(mapped.contents[2]?.parts).toHaveLength(2);
    expect(mapped.contents[2]?.parts[1]).toEqual({
      functionResponse: {
        id: 'b',
        name: 'suggest_kb_for_incident',
        response: { result: ['KB-1'] },
      },
    });
  });
});

describe('parseGeminiResult', () => {
  it('extracts text, tool calls, signatures, and usage', () => {
    const result = parseGeminiResult({
      candidates: [{
        content: {
          parts: [
            { thought: true, text: 'internal' },
            {
              functionCall: { id: 'call_9', name: 'search_knowledge', args: { query: 'vpn' } },
              thoughtSignature: 'sig-tool',
            },
          ],
        },
      }],
      usageMetadata: { promptTokenCount: 11, candidatesTokenCount: 4 },
    });

    expect(result).toEqual({
      content: '',
      toolCalls: [{
        id: 'call_9',
        name: 'search_knowledge',
        arguments: { query: 'vpn' },
        thoughtSignature: 'sig-tool',
      }],
      thoughtSignature: undefined,
      usage: { promptTokens: 11, completionTokens: 4 },
    });
  });

  it('keeps the final text thought signature for the next turn', () => {
    const result = parseGeminiResult({
      candidates: [{
        content: { parts: [{ text: 'VPN is documented in KB-12.', thoughtSignature: 'sig-text' }] },
      }],
    });
    expect(result.content).toBe('VPN is documented in KB-12.');
    expect(result.thoughtSignature).toBe('sig-text');
  });
});

describe('buildGeminiRequest', () => {
  it('sends JSON Schema tool declarations and a stable temperature', () => {
    const body = buildGeminiRequest(
      [{ role: 'user', content: 'hello' }],
      [{
        name: 'list_catalog_categories',
        description: 'List categories',
        parameters: { type: 'object', properties: {} },
      }],
    );
    expect(body.generationConfig).toEqual({ temperature: 0.2 });
    expect(body.tools).toEqual([{
      functionDeclarations: [{
        name: 'list_catalog_categories',
        description: 'List categories',
        parametersJsonSchema: { type: 'object', properties: {}, additionalProperties: true },
      }],
    }]);
  });
});
