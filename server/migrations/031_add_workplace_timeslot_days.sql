-- Day set for weekday/holiday-specific timeslots.
-- Comma-separated tokens: 0 = Montag … 6 = Sonntag, plus `holiday`.
-- NULL = every day, including public holidays (historical behaviour).
-- The runtime equivalent lives in server/utils/tenantMigrations.ts
-- (add_workplace_timeslot_days); this file is the reference migration.
ALTER TABLE WorkplaceTimeslot
  ADD COLUMN IF NOT EXISTS days VARCHAR(32) DEFAULT NULL AFTER weekday;
