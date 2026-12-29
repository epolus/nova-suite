/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import { isNavItemActive } from './agentNavConfig';

describe('isNavItemActive', () => {
  it('keeps Changes selected on change records', () => {
    expect(isNavItemActive('/changes', '/changes', true)).toBe(true);
    expect(isNavItemActive('/changes', '/changes/new', true)).toBe(true);
    expect(isNavItemActive('/changes', '/changes/ac000000-0000-0000-0000-000000000001', true)).toBe(true);
  });

  it('selects only Change Calendar on the calendar route', () => {
    expect(isNavItemActive('/changes', '/changes/calendar', true)).toBe(false);
    expect(isNavItemActive('/changes/calendar', '/changes/calendar', true)).toBe(true);
  });

  it('keeps Workflows and Workflow Editor mutually exclusive', () => {
    expect(isNavItemActive('/admin/workflows', '/admin/workflows/editor', true)).toBe(false);
    expect(isNavItemActive('/admin/workflows/editor', '/admin/workflows/editor', true)).toBe(true);
    expect(isNavItemActive('/admin/workflows', '/admin/workflows', true)).toBe(true);
  });
});
