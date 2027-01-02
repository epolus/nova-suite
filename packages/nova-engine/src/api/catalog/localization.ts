/* SPDX-License-Identifier: AGPL-3.0-only */

import type { Request } from 'express';
import type { PoolClient } from 'pg';
import {
  isCatalogTranslationLocale,
  normalizeLocale,
  overlayCatalogFormSchema,
  resolveCatalogText,
  type CatalogFormLabels,
  type CatalogTextTranslation,
} from '@nova-suite/shared';
import { BadRequest } from '../../middleware/errorHandler';
import { loadUserLocales } from '../../notifications/recipient-locale';

export type CategoryTranslationInput = {
  locale: string;
  name?: string | null;
  description?: string | null;
};

export type ItemTranslationInput = {
  locale: string;
  name?: string | null;
  short_description?: string | null;
  description?: string | null;
  form_labels?: CatalogFormLabels | null;
};

type ItemRow = {
  id: string;
  category_id: string;
  name: string;
  short_description: string | null;
  description: string | null;
  form_schema: unknown;
  category_name?: string | null;
  [key: string]: unknown;
};

type CategoryRow = {
  id: string;
  name: string;
  description: string | null;
  [key: string]: unknown;
};

function blankToNull(value: unknown): string | null {
  if (value == null) return null;
  const text = String(value).trim();
  return text ? text : null;
}

export function normalizeCategoryTranslations(raw: unknown): CategoryTranslationInput[] {
  if (raw == null) return [];
  if (!Array.isArray(raw)) throw BadRequest('translations must be an array');
  const seen = new Set<string>();
  const translations: CategoryTranslationInput[] = [];
  for (const entry of raw as Array<Record<string, unknown>>) {
    const locale = String(entry.locale || '').trim().toLowerCase();
    if (!isCatalogTranslationLocale(locale)) {
      throw BadRequest(`unsupported catalog locale "${locale}"`);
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

function normalizeFormLabels(raw: unknown): CatalogFormLabels {
  if (raw == null) return { fields: {} };
  if (typeof raw !== 'object' || Array.isArray(raw)) throw BadRequest('form_labels must be an object');
  const fieldsRaw = (raw as { fields?: unknown }).fields;
  if (fieldsRaw == null) return { fields: {} };
  if (typeof fieldsRaw !== 'object' || Array.isArray(fieldsRaw)) {
    throw BadRequest('form_labels.fields must be an object');
  }
  const fields: NonNullable<CatalogFormLabels['fields']> = {};
  for (const [fieldName, value] of Object.entries(fieldsRaw as Record<string, unknown>)) {
    if (!fieldName || !value || typeof value !== 'object' || Array.isArray(value)) continue;
    const record = value as Record<string, unknown>;
    const options: Record<string, string> = {};
    if (record.options && typeof record.options === 'object' && !Array.isArray(record.options)) {
      for (const [option, label] of Object.entries(record.options as Record<string, unknown>)) {
        const text = blankToNull(label);
        if (text) options[option] = text;
      }
    }
    fields[fieldName] = {
      label: blankToNull(record.label),
      placeholder: blankToNull(record.placeholder),
      helpText: blankToNull(record.helpText),
      options,
    };
  }
  return { fields };
}

export function normalizeItemTranslations(raw: unknown): ItemTranslationInput[] {
  if (raw == null) return [];
  if (!Array.isArray(raw)) throw BadRequest('translations must be an array');
  const seen = new Set<string>();
  const translations: ItemTranslationInput[] = [];
  for (const entry of raw as Array<Record<string, unknown>>) {
    const locale = String(entry.locale || '').trim().toLowerCase();
    if (!isCatalogTranslationLocale(locale)) {
      throw BadRequest(`unsupported catalog locale "${locale}"`);
    }
    if (seen.has(locale)) throw BadRequest(`duplicate locale "${locale}" in translations`);
    seen.add(locale);
    translations.push({
      locale,
      name: blankToNull(entry.name),
      short_description: blankToNull(entry.short_description),
      description: blankToNull(entry.description),
      form_labels: normalizeFormLabels(entry.form_labels),
    });
  }
  return translations;
}

export async function resolveCatalogRequestLocale(req: Request, client: PoolClient): Promise<string> {
  const requested = normalizeLocale(typeof req.query.locale === 'string' ? req.query.locale : '');
  if (requested) return requested;
  const userId = req.user?.id;
  if (!userId) return 'en';
  const locales = await loadUserLocales(client, [userId]);
  return locales.get(userId) || 'en';
}

export async function loadCategoryTranslations(
  client: PoolClient,
  categoryIds: string[],
): Promise<Map<string, CategoryTranslationInput[]>> {
  const grouped = new Map<string, CategoryTranslationInput[]>();
  if (categoryIds.length === 0) return grouped;
  const result = await client.query<CategoryTranslationInput & { category_id: string }>(
    `SELECT category_id, locale, name, description
     FROM service_category_translations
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

export async function loadItemTranslations(
  client: PoolClient,
  itemIds: string[],
): Promise<Map<string, ItemTranslationInput[]>> {
  const grouped = new Map<string, ItemTranslationInput[]>();
  if (itemIds.length === 0) return grouped;
  const result = await client.query<ItemTranslationInput & { service_item_id: string }>(
    `SELECT service_item_id, locale, name, short_description, description, form_labels
     FROM service_item_translations
     WHERE service_item_id = ANY($1::uuid[])
     ORDER BY locale`,
    [itemIds],
  );
  for (const row of result.rows) {
    const list = grouped.get(row.service_item_id) || [];
    list.push({
      locale: row.locale,
      name: row.name,
      short_description: row.short_description,
      description: row.description,
      form_labels: row.form_labels || { fields: {} },
    });
    grouped.set(row.service_item_id, list);
  }
  return grouped;
}

export function overlayCategory<T extends CategoryRow>(
  category: T,
  translations: CategoryTranslationInput[],
  locale: string,
): T {
  return {
    ...category,
    name: resolveCatalogText(category.name, translations, locale, 'name') || category.name,
    description: resolveCatalogText(category.description, translations, locale, 'description'),
  };
}

export function overlayItem<T extends ItemRow>(
  item: T,
  translations: ItemTranslationInput[],
  categoryTranslations: CategoryTranslationInput[],
  locale: string,
): T {
  const categoryName = item.category_name
    ? (resolveCatalogText(item.category_name, categoryTranslations, locale, 'name') || item.category_name)
    : item.category_name;
  return {
    ...item,
    name: resolveCatalogText(item.name, translations, locale, 'name') || item.name,
    short_description: resolveCatalogText(item.short_description, translations, locale, 'short_description'),
    description: resolveCatalogText(item.description, translations, locale, 'description'),
    form_schema: overlayCatalogFormSchema(item.form_schema, translations as CatalogTextTranslation[], locale),
    category_name: categoryName,
  };
}

export async function replaceCategoryTranslations(
  client: PoolClient,
  categoryId: string,
  translations: CategoryTranslationInput[],
): Promise<void> {
  await client.query(
    `DELETE FROM service_category_translations WHERE category_id = $1`,
    [categoryId],
  );
  for (const translation of translations) {
    if (!translation.name && !translation.description) continue;
    await client.query(
      `INSERT INTO service_category_translations (tenant_id, category_id, locale, name, description)
       VALUES (current_tenant_id(), $1, $2, $3, $4)`,
      [categoryId, translation.locale, translation.name || null, translation.description || null],
    );
  }
}

export async function replaceItemTranslations(
  client: PoolClient,
  itemId: string,
  translations: ItemTranslationInput[],
): Promise<void> {
  await client.query(
    `DELETE FROM service_item_translations WHERE service_item_id = $1`,
    [itemId],
  );
  for (const translation of translations) {
    const labels = translation.form_labels || { fields: {} };
    const hasLabels = Object.keys(labels.fields || {}).length > 0;
    if (!translation.name && !translation.short_description && !translation.description && !hasLabels) continue;
    await client.query(
      `INSERT INTO service_item_translations (
         tenant_id, service_item_id, locale, name, short_description, description, form_labels
       ) VALUES (current_tenant_id(), $1, $2, $3, $4, $5, $6::jsonb)`,
      [
        itemId,
        translation.locale,
        translation.name || null,
        translation.short_description || null,
        translation.description || null,
        JSON.stringify(labels),
      ],
    );
  }
}

export async function localizeCatalogCategories<T extends CategoryRow>(
  req: Request,
  client: PoolClient,
  categories: T[],
  designer: boolean,
): Promise<Array<T & { translations?: CategoryTranslationInput[] }>> {
  const translations = await loadCategoryTranslations(client, categories.map((row) => row.id));
  if (designer) {
    return categories.map((category) => ({
      ...category,
      translations: translations.get(category.id) || [],
    }));
  }
  const locale = await resolveCatalogRequestLocale(req, client);
  return categories.map((category) => overlayCategory(category, translations.get(category.id) || [], locale));
}

export async function localizeCatalogItems<T extends ItemRow>(
  req: Request,
  client: PoolClient,
  items: T[],
  designer: boolean,
): Promise<Array<T & { translations?: ItemTranslationInput[] }>> {
  const itemTranslations = await loadItemTranslations(client, items.map((row) => row.id));
  if (designer) {
    return items.map((item) => ({
      ...item,
      translations: itemTranslations.get(item.id) || [],
    }));
  }
  const locale = await resolveCatalogRequestLocale(req, client);
  const categoryTranslations = await loadCategoryTranslations(
    client,
    [...new Set(items.map((item) => item.category_id))],
  );
  return items.map((item) => overlayItem(
    item,
    itemTranslations.get(item.id) || [],
    categoryTranslations.get(item.category_id) || [],
    locale,
  ));
}

export async function localizeCartServiceItems<T extends ItemRow>(
  req: Request,
  client: PoolClient,
  items: T[],
): Promise<T[]> {
  return localizeCatalogItems(req, client, items, false);
}

export async function localizeRequestNames<T extends { service_item_id?: string; service_item_name?: string | null }>(
  req: Request,
  client: PoolClient,
  rows: T[],
): Promise<T[]> {
  const ids = [...new Set(rows.map((row) => row.service_item_id).filter((id): id is string => Boolean(id)))];
  if (ids.length === 0) return rows;
  const locale = await resolveCatalogRequestLocale(req, client);
  const translations = await loadItemTranslations(client, ids);
  return rows.map((row) => {
    if (!row.service_item_id || !row.service_item_name) return row;
    return {
      ...row,
      service_item_name: resolveCatalogText(
        row.service_item_name,
        translations.get(row.service_item_id) || [],
        locale,
        'name',
      ) || row.service_item_name,
    };
  });
}

export async function localizedItemName(
  client: PoolClient,
  itemId: string,
  canonicalName: string,
  locale: string,
): Promise<string> {
  const translations = await loadItemTranslations(client, [itemId]);
  return resolveCatalogText(canonicalName, translations.get(itemId) || [], locale, 'name') || canonicalName;
}

export async function localizeCatalogTaskLabels<T extends {
  service_item_id?: string;
  service_item_name?: string | null;
  category_id?: string;
  category_name?: string | null;
}>(
  req: Request,
  client: PoolClient,
  rows: T[],
): Promise<T[]> {
  if (rows.length === 0) return rows;
  const locale = await resolveCatalogRequestLocale(req, client);
  const itemIds = [...new Set(rows.map((row) => row.service_item_id).filter((id): id is string => Boolean(id)))];
  const categoryIds = [...new Set(rows.map((row) => row.category_id).filter((id): id is string => Boolean(id)))];
  const [itemTranslations, categoryTranslations] = await Promise.all([
    loadItemTranslations(client, itemIds),
    loadCategoryTranslations(client, categoryIds),
  ]);
  return rows.map((row) => {
    const next = { ...row };
    if (row.service_item_id && row.service_item_name) {
      next.service_item_name = resolveCatalogText(
        row.service_item_name,
        itemTranslations.get(row.service_item_id) || [],
        locale,
        'name',
      ) || row.service_item_name;
    }
    if (row.category_id && row.category_name) {
      next.category_name = resolveCatalogText(
        row.category_name,
        categoryTranslations.get(row.category_id) || [],
        locale,
        'name',
      ) || row.category_name;
    }
    return next;
  });
}
