# Knowledge article localization

Knowledge categories and articles can be translated per UI language. English stays on the parent rows and is the fallback. Admin category lists stay in English so authors keep editing the source language.

## What is translated

- Category name and description
- Article title and content

Supported translation locales: `de`, `de-ch`, `fr`, `it`. English is not stored as a translation row. RTL and additional languages are out of scope.

## Fallback

Reader views resolve knowledge text in this order:

1. The requested locale (`?locale=` from the UI, otherwise the signed-in user's `ui:locale`, `preferred_language`, tenant `default_locale`, then `en`)
2. The base language (`de-ch` → `de`)
3. The English columns on `knowledge_categories` and `knowledge_articles`

Empty translated fields fall back individually. A German title with missing content still shows the English body.

## Where translations appear

Localized:

- Knowledge list, article view, and in-page search
- Knowledge category filters
- Global search
- Incident knowledge suggestions and linked resolution titles
- Knowledge approval titles
- Service runbook titles

English:

- Knowledge category admin lists, so authors keep editing the source language
- Notifications and automation that copy the stored English title

Author reads with `include_translations=true` return the English fields plus a `translations` array when the user can contribute to that knowledge base.

## Editing translations

1. Open a knowledge article.
2. Choose a language tab. English remains required.
3. Add a language, copy from English, or remove a language.
4. On a non-English tab, edit the translated title and content. Workflow fields stay on the English tab.

Published articles stay read-only for the English body. Contributors can still save translations on a published article without creating a new version. Creating a new version copies the current translations onto the draft.

Saving replaces that article’s or category’s translation rows.

Category translations are edited on **Admin → Knowledge workflows**.

## Search

Knowledge list search and global search match both the English text and translation rows, then return the viewer’s localized title. Incident suggestion queries also match translated article text.

## Schema

Apply `infra/postgres/migrations/v00.01.72__knowledge_localization.sql` on existing databases and set `DB_SCHEMA_VERSION=v00.01.72`. Fresh installs already include `knowledge_category_translations` and `knowledge_article_translations` in `infra/postgres/init.sql`. See [UPGRADE_STRATEGY.md](UPGRADE_STRATEGY.md).
