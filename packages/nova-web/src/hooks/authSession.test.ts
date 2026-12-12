/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import { isAgentRole } from '@/utils/roles';

describe('auth role helpers used by session gates', () => {
  it('treats fulfiller as an agent role', () => {
    expect(isAgentRole(['fulfiller'])).toBe(true);
  });

  it('keeps end users outside the agent workspace', () => {
    expect(isAgentRole(['user'])).toBe(false);
  });
});
