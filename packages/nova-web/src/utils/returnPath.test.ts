/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import { safeReturnPath } from './returnPath';

describe('safeReturnPath', () => {
  it('keeps same-origin application paths', () => {
    expect(safeReturnPath('/incidents/42?tab=notes')).toBe('/incidents/42?tab=notes');
  });

  it('rejects open redirects and login loops', () => {
    expect(safeReturnPath('https://evil.example/phish')).toBe('/');
    expect(safeReturnPath('//evil.example')).toBe('/');
    expect(safeReturnPath('/login')).toBe('/');
    expect(safeReturnPath('/\\evil')).toBe('/');
    expect(safeReturnPath(null)).toBe('/');
  });
});
