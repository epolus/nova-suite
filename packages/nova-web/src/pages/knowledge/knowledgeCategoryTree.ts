/* SPDX-License-Identifier: AGPL-3.0-only */
import type { KnowledgeCategory } from '../../api/client';

export function knowledgeCategoryLabels(categories: KnowledgeCategory[]): Map<string, string> {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const cache = new Map<string, string>();
  const labelFor = (id: string): string => {
    if (cache.has(id)) return cache.get(id)!;
    const current = byId.get(id);
    if (!current) return id;
    const label = current.parent_id && byId.has(current.parent_id)
      ? `${labelFor(current.parent_id)} / ${current.name}`
      : current.name;
    cache.set(id, label);
    return label;
  };
  const map = new Map<string, string>();
  categories.forEach((c) => map.set(c.id, labelFor(c.id)));
  return map;
}

export function knowledgeCategoryCounts(
  categories: KnowledgeCategory[],
  directCategoryCounts: Record<string, number>,
  uncategorizedCount: number,
): { counts: Map<string, number>; uncategorized: number } {
  const counts = new Map<string, number>();
  const children = new Map<string, string[]>();
  for (const category of categories) {
    if (!category.parent_id) continue;
    const list = children.get(category.parent_id) || [];
    list.push(category.id);
    children.set(category.parent_id, list);
  }
  const descendants = (id: string): string[] => [id, ...(children.get(id) || []).flatMap(descendants)];
  for (const category of categories) {
    const ids = descendants(category.id);
    counts.set(category.id, ids.reduce((sum, id) => sum + (directCategoryCounts[id] || 0), 0));
  }
  return { counts, uncategorized: uncategorizedCount };
}
