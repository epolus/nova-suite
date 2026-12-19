/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import { resolveOpenedVia } from './opened-via';

describe('resolveOpenedVia', () => {
  it('forces system channels', () => {
    expect(resolveOpenedVia({ forced: 'ess', requested: 'phone' })).toBe('ess');
    expect(resolveOpenedVia({ forced: 'monitoring' })).toBe('monitoring');
  });

  it('lets agents pick intake channels and defaults to phone', () => {
    expect(resolveOpenedVia({ agentCreate: true, requested: 'walk_in' })).toBe('walk_in');
    expect(resolveOpenedVia({ agentCreate: true, requested: 'monitoring' })).toBe('phone');
    expect(resolveOpenedVia({ agentCreate: true })).toBe('phone');
  });

  it('defaults unauthenticated API create to api', () => {
    expect(resolveOpenedVia({ apiDefault: true, requested: 'import' })).toBe('api');
    expect(resolveOpenedVia({ apiDefault: true, requested: 'email' })).toBe('email');
  });
});
