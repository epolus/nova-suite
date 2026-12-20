/* SPDX-License-Identifier: AGPL-3.0-only */
export const CATALOG_EDITOR_LOCALES = ['en', 'de', 'de-ch', 'fr', 'it'] as const;
export type CatalogEditorLocale = (typeof CATALOG_EDITOR_LOCALES)[number];
