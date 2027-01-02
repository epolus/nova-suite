/* SPDX-License-Identifier: AGPL-3.0-only */

import type { Request } from 'express';
import type { PoolClient } from 'pg';
import { catalogLocaleChain, isCatalogTranslationLocale } from '@nova-suite/shared';
import { BadRequest } from '../../middleware/errorHandler';
import { resolveCatalogRequestLocale } from '../catalog/localization';

export type KnowledgeCategoryTranslationInput = {
  locale: string;
  name?: string | null;
  description?: string | null;
};

export type KnowledgeArticleTranslationInput = {
  locale: string;
  title?: string | null;
  content?: string | null;
};

type ArticleRow = {
  id: string;
  title: string;
  content?: string | null;
  category_id?: string | null;
  category_name?: string | null;
  [key: string]: unknown;
};

type CategoryRow = {
  id: string;
  name: string;
  description?: string | null;
  parent_id?: string | null;
  parent_name?: string | null;
  [key: string]: unknown;
};

function blankToNull(value: unknown): string | null {
  if (value == null) return null;
  const text = String(value).trim();
  return text ? text : null;
}

function filled(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? value : null;
}

export function resolveKnowledgeText(
  canonical: string | null | undefined,
  translations: Array<{ locale: string; title?: string | null; content?: string | null; name?: string | null; description?: string | null }>,
  requestedLocale: string,
  field: 'title' | 'content' | 'name' | 'description',
): string | null {
  const byLocale = new Map(translations.map((row) => [row.locale, row]));
  for (const locale of catalogLocaleChain(requestedLocale)) {
    const value = filled(byLocale.get(locale)?.[field] ?? null);
    if (value) return value;
  }
  return canonical ?? null;
}

export function normalizeKnowledgeCategoryTranslations(raw: unknown): KnowledgeCategoryTranslationInput[] {
  if (raw == null) return [];
  if (!Array.isArray(raw)) throw BadRequest('translations must be an array');
  const seen = new Set<string>();
  const translations: KnowledgeCategoryTranslationInput[] = [];
  for (const entry of raw as Array<Record<string, unknown>>) {
    const locale = String(entry.locale || '').trim().toLowerCase();
    if (!isCatalogTranslationLocale(locale)) {
      throw BadRequest(`unsupported knowledge locale "${locale}"`);
    }
    if (seen.has(locale)) throw BadRequest(`duplicate locale "${locale}" in translations`);
    seen.add(locale);
    translations.push({
      locale,
      name: blankToNull(entry.name),
      description: blankToNull(entry.description),
    });
  }
  return translations;
}

export function normalizeKnowledgeArticleTranslations(raw: unknown): KnowledgeArticleTranslationInput[] {
  if (raw == null) return [];
  if (!Array.isArray(raw)) throw BadRequest('translations must be an array');
  const seen = new Set<string>();
  const translations: KnowledgeArticleTranslationInput[] = [];
  for (const entry of raw as Array<Record<string, unknown>>) {
    const locale = String(entry.locale || '').trim().toLowerCase();
    if (!isCatalogTranslationLocale(locale)) {
      throw BadRequest(`unsupported knowledge locale "${locale}"`);
    }
    if (seen.has(locale)) throw BadRequest(`duplicate locale "${locale}" in translations`);
    seen.add(locale);
    translations.push({
      locale,
      title: blankToNull(entry.title),
      content: blankToNull(entry.content),
    });
  }
  return translations;
}

export async function loadKnowledgeCategoryTranslations(
  client: PoolClient,
  categoryIds: string[],
): Promise<Map<string, KnowledgeCategoryTranslationInput[]>> {
  const grouped = new Map<string, KnowledgeCategoryTranslationInput[]>();
  if (categoryIds.length === 0) return grouped;
  const result = await client.query<KnowledgeCategoryTranslationInput & { category_id: string }>(
    `SELECT category_id, locale, name, description
     FROM knowledge_category_translations
     WHERE category_id = ANY($1::uuid[])
     ORDER BY locale`,
    [categoryIds],
  );
  for (const row of result.rows) {
    const list = grouped.get(row.category_id) || [];
    list.push({ locale: row.locale, name: row.name, description: row.description });
    grouped.set(row.category_id, list);
  }
  return grouped;
}

export async function loadKnowledgeArticleTranslations(
  client: PoolClient,
  articleIds: string[],
): Promise<Map<string, KnowledgeArticleTranslationInput[]>> {
  const grouped = new Map<string, KnowledgeArticleTranslationInput[]>();
  if (articleIds.length === 0) return grouped;
  const result = await client.query<KnowledgeArticleTranslationInput & { article_id: string }>(
    `SELECT article_id, locale, title, content
     FROM knowledge_article_translations
     WHERE article_id = ANY($1::uuid[])
     ORDER BY locale`,
    [articleIds],
  );
  for (const row of result.rows) {
    const list = grouped.get(row.article_id) || [];
    list.push({ locale: row.locale, title: row.title, content: row.content });
    grouped.set(row.article_id, list);
  }
  return grouped;
}

export async function replaceKnowledgeCategoryTranslations(
  client: PoolClient,
  categoryId: string,
  translations: KnowledgeCategoryTranslationInput[],
): Promise<void> {
  await client.query(
    `DELETE FROM knowledge_category_translations WHERE category_id = $1`,
    [categoryId],
  );
  for (const translation of translations) {
    if (!translation.name && !translation.description) continue;
    await client.query(
      `INSERT INTO knowledge_category_translations (tenant_id, category_id, locale, name, description)
       VALUES (current_tenant_id(), $1, $2, $3, $4)`,
      [categoryId, translation.locale, translation.name || null, translation.description || null],
    );
  }
}

export async function replaceKnowledgeArticleTranslations(
  client: PoolClient,
  articleId: string,
  translations: KnowledgeArticleTranslationInput[],
): Promise<void> {
  await client.query(
    `DELETE FROM knowledge_article_translations WHERE article_id = $1`,
    [articleId],
  );
  for (const translation of translations) {
    if (!translation.title && !translation.content) continue;
    await client.query(
      `INSERT INTO knowledge_article_translations (tenant_id, article_id, locale, title, content)
       VALUES (current_tenant_id(), $1, $2, $3, $4)`,
      [articleId, translation.locale, translation.title || null, translation.content || null],
    );
  }
}

export async function copyKnowledgeArticleTranslations(
  client: PoolClient,
  sourceArticleId: string,
  targetArticleId: string,
): Promise<void> {
  await client.query(
    `INSERT INTO knowledge_article_translations (tenant_id, article_id, locale, title, content)
     SELECT tenant_id, $2, locale, title, content
     FROM knowledge_article_translations
     WHERE article_id = $1`,
    [sourceArticleId, targetArticleId],
  );
}

export function overlayKnowledgeCategory<T extends CategoryRow>(
  category: T,
  translations: KnowledgeCategoryTranslationInput[],
  parentTranslations: KnowledgeCategoryTranslationInput[],
  locale: string,
): T {
  return {
    ...category,
    name: resolveKnowledgeText(category.name, translations, locale, 'name') || category.name,
    description: resolveKnowledgeText(category.description, translations, locale, 'description'),
    parent_name: category.parent_name
      ? (resolveKnowledgeText(category.parent_name, parentTranslations, locale, 'name') || category.parent_name)
      : category.parent_name,
  };
}

export function overlayKnowledgeArticle<T extends ArticleRow>(
  article: T,
  translations: KnowledgeArticleTranslationInput[],
  categoryTranslations: KnowledgeCategoryTranslationInput[],
  locale: string,
): T {
  const next = {
    ...article,
    title: resolveKnowledgeText(article.title, translations, locale, 'title') || article.title,
  };
  if (article.content !== undefined) {
    next.content = resolveKnowledgeText(article.content, translations, locale, 'content');
  }
  if (article.category_name) {
    next.category_name = resolveKnowledgeText(article.category_name, categoryTranslations, locale, 'name') || article.category_name;
  }
  return next;
}

export async function localizeKnowledgeCategories<T extends CategoryRow>(
  req: Request,
  client: PoolClient,
  categories: T[],
  designer: boolean,
): Promise<Array<T & { translations?: KnowledgeCategoryTranslationInput[] }>> {
  const translations = await loadKnowledgeCategoryTranslations(client, categories.map((row) => row.id));
  if (designer) {
    return categories.map((category) => ({
      ...category,
      translations: translations.get(category.id) || [],
    }));
  }
  const locale = await resolveCatalogRequestLocale(req, client);
  return categories.map((category) => overlayKnowledgeCategory(
    category,
    translations.get(category.id) || [],
    category.parent_id ? (translations.get(category.parent_id) || []) : [],
    locale,
  ));
}

export async function localizeKnowledgeArticles<T extends ArticleRow>(
  req: Request,
  client: PoolClient,
  articles: T[],
  includeTranslations: boolean,
): Promise<Array<T & { translations?: KnowledgeArticleTranslationInput[] }>> {
  const articleTranslations = await loadKnowledgeArticleTranslations(client, articles.map((row) => row.id));
  if (includeTranslations) {
    return articles.map((article) => ({
      ...article,
      translations: articleTranslations.get(article.id) || [],
    }));
  }
  const locale = await resolveCatalogRequestLocale(req, client);
  const categoryIds = [...new Set(articles.map((article) => article.category_id).filter((id): id is string => Boolean(id)))];
  const categoryTranslations = await loadKnowledgeCategoryTranslations(client, categoryIds);
  return articles.map((article) => {
    const translations = articleTranslations.get(article.id) || [];
    const overlaid = overlayKnowledgeArticle(
      article,
      translations,
      article.category_id ? (categoryTranslations.get(article.category_id) || []) : [],
      locale,
    );
    const excerpt = (article as { excerpt?: unknown }).excerpt;
    if (typeof excerpt === 'string') {
      const localizedContent = resolveKnowledgeText(null, translations, locale, 'content');
      if (localizedContent) (overlaid as { excerpt?: string }).excerpt = localizedContent.slice(0, 260);
    }
    return overlaid;
  });
}

export async function localizeKnowledgeTitleRows<T extends Record<string, unknown>>(
  req: Request,
  client: PoolClient,
  rows: T[],
  idKey: string,
  titleKey: string,
): Promise<T[]> {
  const ids = [...new Set(rows.map((row) => row[idKey]).filter((id): id is string => typeof id === 'string' && Boolean(id)))];
  if (ids.length === 0) return rows;
  const locale = await resolveCatalogRequestLocale(req, client);
  const translations = await loadKnowledgeArticleTranslations(client, ids);
  return rows.map((row) => {
    const id = row[idKey];
    const title = row[titleKey];
    if (typeof id !== 'string' || typeof title !== 'string') return row;
    return {
      ...row,
      [titleKey]: resolveKnowledgeText(title, translations.get(id) || [], locale, 'title') || title,
    };
  });
}

export async function wantsKnowledgeTranslations(req: Request, client: PoolClient, knowledgeBaseId?: string | null): Promise<boolean> {
  if (req.query.include_translations !== 'true') return false;
  const result = await client.query<{ can: boolean }>(
    `SELECT knowledge_is_staff() OR ($1::uuid IS NOT NULL AND knowledge_can_contribute($1::uuid)) AS can`,
    [knowledgeBaseId || null],
  );
  return Boolean(result.rows[0]?.can);
}
