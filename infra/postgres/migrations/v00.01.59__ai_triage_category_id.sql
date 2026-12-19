-- SPDX-License-Identifier: AGPL-3.0-only
-- Migration v00.01.59: Keep AI triage categories tied to the incident catalog.

ALTER TABLE incident_ai_suggestions
  ADD COLUMN IF NOT EXISTS suggested_category_id uuid REFERENCES incident_categories(id) ON DELETE SET NULL;
