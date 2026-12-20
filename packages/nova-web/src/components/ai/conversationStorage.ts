/* SPDX-License-Identifier: AGPL-3.0-only */
import { getSessionUserId } from '../../api/http';
import type { AiPersona } from '../../api/types';

const STORAGE_PREFIX = 'nova.ai.conversation';

export function conversationStorageKey(persona: AiPersona, userId = getSessionUserId()): string {
  return `${STORAGE_PREFIX}.${persona}.${userId ?? 'anon'}`;
}

export function readStoredConversationId(persona: AiPersona): string | null {
  try {
    const value = sessionStorage.getItem(conversationStorageKey(persona));
    return value && value.trim() ? value : null;
  } catch {
    return null;
  }
}

export function writeStoredConversationId(persona: AiPersona, conversationId: string): void {
  try {
    sessionStorage.setItem(conversationStorageKey(persona), conversationId);
  } catch {
    // storage unavailable
  }
}

export function clearStoredConversationId(persona: AiPersona): void {
  try {
    sessionStorage.removeItem(conversationStorageKey(persona));
  } catch {
    // storage unavailable
  }
}
