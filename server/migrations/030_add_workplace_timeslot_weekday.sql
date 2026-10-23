-- Weekday-specific timeslots: 0 = Montag … 6 = Sonntag, NULL = all days.
-- Existing rows keep NULL and therefore apply on every day, as before.
-- The runtime equivalent lives in server/utils/tenantMigrations.ts
-- (add_workplace_timeslot_weekday); this file is the reference migration.
ALTER TABLE WorkplaceTimeslot
  ADD COLUMN IF NOT EXISTS weekday TINYINT UNSIGNED DEFAULT NULL AFTER label;
