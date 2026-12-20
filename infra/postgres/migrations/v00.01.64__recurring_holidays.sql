-- SPDX-License-Identifier: AGPL-3.0-only
-- Annual holidays repeat on the same month and day. Existing rows stay one-time.

ALTER TABLE holidays
  ADD COLUMN IF NOT EXISTS recurs_annually boolean NOT NULL DEFAULT false;

ALTER TABLE holidays
  DROP CONSTRAINT IF EXISTS holidays_calendar_id_holiday_date_key;

CREATE UNIQUE INDEX IF NOT EXISTS uq_holidays_calendar_date
  ON holidays(calendar_id, holiday_date)
  WHERE recurs_annually = false;

CREATE UNIQUE INDEX IF NOT EXISTS uq_holidays_calendar_recurring
  ON holidays(calendar_id, (EXTRACT(MONTH FROM holiday_date)), (EXTRACT(DAY FROM holiday_date)))
  WHERE recurs_annually = true;
