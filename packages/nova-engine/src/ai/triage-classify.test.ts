/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import {
  alignSuggestionToCatalog,
  heuristicTriage,
  matchCatalogCategory,
  resolveCatalogCategory,
  type CatalogCategory,
} from './triage-classify';

const catalog: CatalogCategory[] = [
  { id: 'hw', name: 'Hardware', parent_id: null, parent_name: null, description: null },
  { id: 'laptop', name: 'Laptop', parent_id: 'hw', parent_name: 'Hardware', description: null },
  { id: 'sw', name: 'Software', parent_id: null, parent_name: null, description: null },
  { id: 'email', name: 'Email', parent_id: 'sw', parent_name: 'Software', description: null },
  { id: 'net', name: 'Network', parent_id: null, parent_name: null, description: null },
  { id: 'vpn', name: 'VPN', parent_id: 'net', parent_name: 'Network', description: null },
];

describe('heuristicTriage', () => {
  it('maps a network outage to the Network category', () => {
    const suggestion = heuristicTriage('network down in building', null, catalog);
    expect(suggestion.suggested_category).toBe('Network');
    expect(suggestion.suggested_category_id).toBe('net');
    expect(suggestion.suggested_impact).toBe('high');
    expect(suggestion.suggested_urgency).toBe('high');
    expect(suggestion.suggested_tags).toEqual([]);
  });

  it('does not invent a category that is missing from the catalog', () => {
    const suggestion = heuristicTriage('production service outage', null, catalog);
    expect(suggestion.suggested_category).toBeNull();
    expect(suggestion.suggested_category_id).toBeNull();
    expect(suggestion.suggested_impact).toBe('high');
  });

  it('maps mailbox issues to the Email subcategory', () => {
    const suggestion = heuristicTriage('Outlook will not open', null, catalog);
    expect(suggestion.suggested_category).toBe('Software / Email');
    expect(suggestion.suggested_category_id).toBe('email');
  });

  it('prefers the VPN subcategory over Network', () => {
    expect(matchCatalogCategory('vpn drops every hour', catalog)?.id).toBe('vpn');
  });
});

describe('resolveCatalogCategory', () => {
  it('accepts a catalog label and rejects an unknown name', () => {
    expect(resolveCatalogCategory('Software / Email', catalog)?.id).toBe('email');
    expect(resolveCatalogCategory('Availability', catalog)).toBeNull();
  });

  it('drops an LLM category that is not in the catalog', () => {
    const aligned = alignSuggestionToCatalog({
      suggested_category: 'Availability',
      suggested_category_id: null,
      suggested_impact: 'high',
      suggested_urgency: 'high',
      suggested_tags: ['outage'],
      sentiment: 'neutral',
      confidence: 0.7,
      raw_json: { source: 'llm' },
    }, catalog);
    expect(aligned.suggested_category).toBeNull();
    expect(aligned.suggested_tags).toEqual([]);
  });
});
