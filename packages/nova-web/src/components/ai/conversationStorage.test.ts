/* SPDX-License-Identifier: AGPL-3.0-only */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setSessionUser } from '../../api/http';
import {
  clearStoredConversationId,
  conversationStorageKey,
  readStoredConversationId,
  writeStoredConversationId,
} from './conversationStorage';

describe('conversationStorage', () => {
  beforeEach(() => {
    sessionStorage.clear();
    setSessionUser('user-1');
  });

  afterEach(() => {
    sessionStorage.clear();
    setSessionUser(null);
  });

  it('keys conversations by persona and user', () => {
    expect(conversationStorageKey('agent', 'user-1')).toBe('nova.ai.conversation.agent.user-1');
  });

  it('round-trips the active conversation id', () => {
    writeStoredConversationId('agent', 'conv-123');
    expect(readStoredConversationId('agent')).toBe('conv-123');
    expect(readStoredConversationId('ess')).toBeNull();
    clearStoredConversationId('agent');
    expect(readStoredConversationId('agent')).toBeNull();
  });
});
