/* SPDX-License-Identifier: AGPL-3.0-only */

export type ImpactUrgency = 'low' | 'medium' | 'high';

export type CatalogCategory = {
  id: string;
  name: string;
  parent_id: string | null;
  parent_name: string | null;
  description: string | null;
};

export interface TriageSuggestionPayload {
  suggested_category: string | null;
  suggested_category_id: string | null;
  suggested_impact: ImpactUrgency | null;
  suggested_urgency: ImpactUrgency | null;
  suggested_tags: string[];
  sentiment: string | null;
  confidence: number;
  raw_json: Record<string, unknown>;
}

const LEVELS: ImpactUrgency[] = ['low', 'medium', 'high'];

const KEYWORD_HINTS: Array<{ pattern: RegExp; names: string[] }> = [
  { pattern: /\bvpn\b/, names: ['VPN', 'Network'] },
  { pattern: /\b(network|wifi|wi-fi|dns|latency|connectivity)\b/, names: ['Network'] },
  { pattern: /\b(email|outlook|mailbox|smtp)\b/, names: ['Email', 'Software'] },
  { pattern: /\blaptop\b/, names: ['Laptop', 'Hardware'] },
  { pattern: /\b(desktop|printer|monitor|hardware)\b/, names: ['Desktop', 'Hardware'] },
  { pattern: /\b(password|reset|login|mfa|sso|access)\b/, names: ['Access'] },
];

export function clampConfidence(n: number): number {
  if (!Number.isFinite(n)) return 0.5;
  return Math.max(0, Math.min(1, n));
}

export function asLevel(value: unknown): ImpactUrgency | null {
  if (typeof value !== 'string') return null;
  const v = value.toLowerCase().trim() as ImpactUrgency;
  return LEVELS.includes(v) ? v : null;
}

export function categoryLabel(category: CatalogCategory): string {
  return category.parent_name ? `${category.parent_name} / ${category.name}` : category.name;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function nameAppears(text: string, name: string): boolean {
  const trimmed = name.trim();
  if (!trimmed) return false;
  return new RegExp(`\\b${escapeRegExp(trimmed)}\\b`, 'i').test(text);
}

function rankedCategories(categories: CatalogCategory[]): CatalogCategory[] {
  return [...categories].sort((a, b) => {
    const childDelta = Number(Boolean(b.parent_id)) - Number(Boolean(a.parent_id));
    if (childDelta !== 0) return childDelta;
    return b.name.length - a.name.length;
  });
}

export function resolveCatalogCategory(
  raw: string | null | undefined,
  categories: CatalogCategory[],
): CatalogCategory | null {
  const value = raw?.trim().toLowerCase();
  if (!value) return null;

  const byLabel = categories.find((category) => categoryLabel(category).toLowerCase() === value);
  if (byLabel) return byLabel;

  const byName = categories.filter((category) => category.name.toLowerCase() === value);
  if (byName.length === 1) return byName[0] ?? null;

  const roots = byName.filter((category) => !category.parent_id);
  return roots.length === 1 ? roots[0] ?? null : null;
}

export function matchCatalogCategory(
  text: string,
  categories: CatalogCategory[],
): CatalogCategory | null {
  for (const category of rankedCategories(categories)) {
    if (nameAppears(text, category.name)) return category;
  }

  for (const hint of KEYWORD_HINTS) {
    if (!hint.pattern.test(text)) continue;
    for (const name of hint.names) {
      const found = resolveCatalogCategory(name, categories);
      if (found) return found;
    }
  }

  return null;
}

function withCategory(
  payload: Omit<TriageSuggestionPayload, 'suggested_category' | 'suggested_category_id'>,
  category: CatalogCategory | null,
): TriageSuggestionPayload {
  return {
    ...payload,
    suggested_category: category ? categoryLabel(category) : null,
    suggested_category_id: category?.id ?? null,
  };
}

export function alignSuggestionToCatalog(
  suggestion: TriageSuggestionPayload,
  categories: CatalogCategory[],
): TriageSuggestionPayload {
  const matched = suggestion.suggested_category_id
    ? categories.find((category) => category.id === suggestion.suggested_category_id) ?? null
    : resolveCatalogCategory(suggestion.suggested_category, categories);

  return {
    ...suggestion,
    suggested_category: matched ? categoryLabel(matched) : null,
    suggested_category_id: matched?.id ?? null,
    suggested_tags: [],
  };
}

export function heuristicTriage(
  title: string,
  description: string | null,
  categories: CatalogCategory[],
): TriageSuggestionPayload {
  const text = `${title}\n${description ?? ''}`.toLowerCase();
  let impact: ImpactUrgency = 'medium';
  let urgency: ImpactUrgency = 'medium';
  let sentiment = 'neutral';
  let confidence = 0.45;

  if (/\b(outage|down|unavailable|production|all users|critical)\b/.test(text)) {
    impact = 'high';
    urgency = 'high';
    confidence = 0.7;
  } else if (/\b(password|reset|login|mfa|sso|access)\b/.test(text)) {
    impact = 'low';
    urgency = 'medium';
    confidence = 0.6;
  } else if (/\b(email|outlook|mailbox|smtp|network|vpn|wifi|dns|latency|laptop|hardware|printer|monitor)\b/.test(text)) {
    confidence = 0.55;
  }

  const category = matchCatalogCategory(text, categories);
  if (category && confidence < 0.55) confidence = 0.55;

  if (/\b(urgent|asap|immediately|blocked|cannot work)\b/.test(text)) {
    urgency = urgency === 'high' ? 'high' : urgency === 'medium' ? 'high' : 'medium';
    confidence = Math.min(1, confidence + 0.1);
  }
  if (/\b(angry|frustrated|unacceptable|terrible)\b/.test(text)) {
    sentiment = 'negative';
  } else if (/\b(thanks|please|appreciate)\b/.test(text)) {
    sentiment = 'positive';
  }

  return withCategory({
    suggested_impact: impact,
    suggested_urgency: urgency,
    suggested_tags: [],
    sentiment,
    confidence,
    raw_json: { source: 'heuristic' },
  }, category);
}

export function parseLlmJson(content: string): TriageSuggestionPayload | null {
  const match = content.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[0]) as Record<string, unknown>;
    return {
      suggested_category: typeof parsed.category === 'string' ? parsed.category.slice(0, 120) : null,
      suggested_category_id: null,
      suggested_impact: asLevel(parsed.impact),
      suggested_urgency: asLevel(parsed.urgency),
      suggested_tags: [],
      sentiment: typeof parsed.sentiment === 'string' ? parsed.sentiment.slice(0, 40) : null,
      confidence: clampConfidence(Number(parsed.confidence ?? 0.6)),
      raw_json: { source: 'llm', ...parsed },
    };
  } catch {
    return null;
  }
}

export function catalogPromptLines(categories: CatalogCategory[]): string {
  if (categories.length === 0) return 'No incident categories are configured. Return category as null.';
  return `Allowed categories (use one of these labels exactly, or null): ${
    categories.map((category) => categoryLabel(category)).join('; ')
  }.`;
}
