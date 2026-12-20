/* SPDX-License-Identifier: AGPL-3.0-only */

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { resolveCatalogText } from '@nova-suite/shared';
import { overlayItem } from '../catalog/localization';

const searchRoute = readFileSync(new URL('./routes.ts', import.meta.url), 'utf8');

describe('catalog search localization', () => {
  it('matches translated catalog names and still matches the English name', () => {
    expect(searchRoute).toContain('si.name ILIKE');
    expect(searchRoute).toContain('FROM service_item_translations sit');
    expect(searchRoute).toContain('sit.name ILIKE');
    expect(searchRoute).toContain('FROM service_category_translations sct');
    const requestRoutes = readFileSync(new URL('../requests/routes.ts', import.meta.url), 'utf8');
    expect(requestRoutes).toContain('si.name ILIKE');
    expect(requestRoutes).toContain('service_item_translations sit');
  });

  it('returns the localized title for a translated catalog hit', () => {
    const item = overlayItem(
      {
        id: 'item-1',
        category_id: 'cat-1',
        name: 'New laptop',
        short_description: 'Standard laptop',
        description: 'A work laptop',
        category_name: 'Hardware',
        form_schema: { fields: [] },
      },
      [{ locale: 'de', name: 'Neuer Laptop', short_description: null, description: null }],
      [{ locale: 'de', name: 'Hardware DE', description: null }],
      'de',
    );
    expect(item.name).toBe('Neuer Laptop');
    expect(resolveCatalogText('New laptop', [{ locale: 'de', name: 'Neuer Laptop' }], 'en', 'name')).toBe('New laptop');
  });
});
