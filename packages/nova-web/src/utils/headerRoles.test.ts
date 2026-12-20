/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import { summarizeHeaderRoles } from './headerRoles';

describe('summarizeHeaderRoles', () => {
  it('returns an empty summary when there are no roles', () => {
    expect(summarizeHeaderRoles(undefined)).toEqual({ primary: '', extra: 0, title: '' });
    expect(summarizeHeaderRoles([])).toEqual({ primary: '', extra: 0, title: '' });
  });

  it('shows a single role as-is', () => {
    expect(summarizeHeaderRoles(['fulfiller'])).toEqual({
      primary: 'fulfiller',
      extra: 0,
      title: 'fulfiller',
    });
  });

  it('prefers admin and counts the remaining roles', () => {
    expect(summarizeHeaderRoles(['fulfiller', 'admin', 'problem'])).toEqual({
      primary: 'admin',
      extra: 2,
      title: 'fulfiller, admin, problem',
    });
  });
});
