-- Optional short label for a workplace ("Röntgen Früh" → "RF").
-- The Mitarbeiterplan matrix renders one column per day, so service names are
-- shown as their abbreviation there. NULL/empty falls back to a value derived
-- from the name (see src/utils/shiftAbbreviation.ts).
-- The runtime equivalent lives in server/utils/tenantMigrations.ts
-- (add_workplace_short_name); this file is the reference migration.
ALTER TABLE Workplace
  ADD COLUMN IF NOT EXISTS short_name VARCHAR(10) DEFAULT NULL AFTER name;
