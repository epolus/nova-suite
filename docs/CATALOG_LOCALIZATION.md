# Catalog product localization

Catalog categories, service items, and request-form copy can be translated per UI language. English stays on the catalog rows and is the fallback. Admin lists, notifications, automation, and fulfillment templates keep that English text.

## What is translated

- Category name and description
- Service item name, short description, and description
- Request form field label, placeholder, help text, and select/multiselect option **display** labels

Field names, types, required flags, validation, option **values**, and default values stay on the English form schema. Submitted request data stores those canonical option values.

Supported translation locales: `de`, `de-ch`, `fr`, `it`. English is not stored as a translation row.

## Fallback

Employee reads resolve catalog text in this order:

1. The requested locale (`?locale=` from the UI, otherwise the signed-in user's `ui:locale`, `preferred_language`, tenant `default_locale`, then `en`)
2. The base language (`de-ch` → `de`)
3. The English columns on `service_categories` and `service_items`

Empty translated fields fall back individually. A German name with a missing description still shows the English description.

## Where translations appear

Localized:

- Employee catalog, cart, and global search
- Request lists and request detail (item name and form labels)
- Request approval titles
- Request task queues and task detail (service item name)
- Catalog task queues (service item and category name)

English:

- Admin category and service-item lists, so designers keep editing the source language
- Notifications, AI catalog tools, incident titles opened from a catalog request
- Record-link titles, worker automation, and fulfillment name templates such as `{{item.name}}`
- Catalog task names and instructions copied onto `request_tasks`

Designer reads with `include_inactive=true` (and item reads with `include_translations=true` for catalog managers) return the English fields plus a `translations` array.

## Editing translations

1. Open **Admin → Service items** or **Admin → Categories**.
2. Choose a language tab. English remains required.
3. Add a language, copy from English, or remove a language.
4. On a non-English service-item tab, edit names, descriptions, and form copy only. Form structure stays on the English tab.

Saving replaces that item’s or category’s translation rows.

## Search

Global catalog search matches both the English text and translation rows, then returns the viewer’s localized title. Request list search matches the translated service item name as well as the English name. In-page catalog search filters the already localized names and short descriptions.

## Config packages

Exported catalog categories and service items include optional `translations`. Import applies translations only when the package contains them, so an older English-only package does not delete existing translations. ServiceNow import still creates English-only items.

## Schema

Apply `infra/postgres/migrations/v00.01.63__catalog_localization.sql` on existing databases and set `DB_SCHEMA_VERSION=v00.01.63`. Fresh installs already include `service_category_translations` and `service_item_translations` in `infra/postgres/init.sql`. See [UPGRADE_STRATEGY.md](UPGRADE_STRATEGY.md).
