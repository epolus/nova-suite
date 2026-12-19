-- SPDX-License-Identifier: AGPL-3.0-only
-- Migration v00.01.56: Add cancelled to the problem status enum.
-- The new value cannot be used until this transaction commits.

ALTER TYPE problem_status_enum ADD VALUE IF NOT EXISTS 'cancelled';
