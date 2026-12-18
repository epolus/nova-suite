/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import { compactWidgets, sanitizeDashboardLayout } from './layoutUtils';
import type { DashboardLayout, DashboardWidgetInstance } from './types';

const roles = ['admin'];

function widget(
  partial: Pick<DashboardWidgetInstance, 'id' | 'type' | 'x' | 'y' | 'w' | 'h'>,
): DashboardWidgetInstance {
  return partial;
}

describe('compactWidgets', () => {
  it('collapses vertical gaps so saved coords match the rendered grid', () => {
    const widgets = [
      widget({ id: 'a', type: 'stat.open_incidents', x: 0, y: 0, w: 3, h: 3 }),
      // Gap at y=3..5
      widget({ id: 'b', type: 'stat.open_incidents', x: 0, y: 6, w: 3, h: 3 }),
    ];

    const compacted = compactWidgets(widgets);
    expect(compacted.find((item) => item.id === 'a')).toMatchObject({ x: 0, y: 0 });
    expect(compacted.find((item) => item.id === 'b')).toMatchObject({ x: 0, y: 3 });
  });
});

describe('sanitizeDashboardLayout', () => {
  it('compacts on sanitize so refresh loads the on-screen alignment', () => {
    const layout: DashboardLayout = {
      version: 1,
      widgets: [
        widget({ id: 'a', type: 'stat.open_incidents', x: 0, y: 0, w: 3, h: 3 }),
        widget({ id: 'b', type: 'stat.open_incidents', x: 3, y: 8, w: 3, h: 3 }),
      ],
    };

    const sanitized = sanitizeDashboardLayout(layout, roles);
    const b = sanitized.widgets.find((item) => item.id === 'b');
    expect(b?.y).toBeLessThan(8);
  });
});
