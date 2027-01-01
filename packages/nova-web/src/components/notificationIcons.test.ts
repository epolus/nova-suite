/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import { agentNav } from './layout/agentNavConfig';
import { notificationIconName } from './notificationIcons';

describe('notificationIconName', () => {
  it('uses the same icons as the matching navigation destinations', () => {
    const navIconByPath = Object.fromEntries(agentNav.map((item) => [item.to, item.icon]));
    expect(notificationIconName({ type: 'assignment', entity_type: 'incident' })).toBe(navIconByPath['/incidents']);
    expect(notificationIconName({ type: 'sla_warning', entity_type: 'major_incident' })).toBe(navIconByPath['/major-incidents']);
    expect(notificationIconName({ type: 'workflow', entity_type: 'change' })).toBe(navIconByPath['/changes']);
    expect(notificationIconName({ type: 'mention', entity_type: 'problem' })).toBe(navIconByPath['/problems']);
    expect(notificationIconName({ type: 'assignment', entity_type: 'request' })).toBe(navIconByPath['/requests']);
    expect(notificationIconName({ type: 'mention', entity_type: 'knowledge' })).toBe(navIconByPath['/knowledge']);
    expect(notificationIconName({ type: 'workflow', entity_type: 'alert' })).toBe(navIconByPath['/alerts']);
  });

  it('falls back to navigation icons when the record type is missing', () => {
    expect(notificationIconName({ type: 'assignment', entity_type: null })).toBe('check');
    expect(notificationIconName({ type: 'sla_warning', entity_type: null })).toBe('sla');
    expect(notificationIconName({ type: 'workflow', entity_type: null })).toBe('workflow');
    expect(notificationIconName({ type: 'mention', entity_type: 'unknown' })).toBe('users');
  });
});
