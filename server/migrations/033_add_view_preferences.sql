-- Per-user view state for the planning pages. One JSON object keyed by page
-- (`staffPlan`, `schedule`, `wishList`, …), so a page can remember its
-- granularity, selected month, person or filter between visits.
-- Personal and cosmetic: never part of another user's profile operations.
-- The runtime equivalent lives in server/utils/masterMigrations.ts
-- (add_view_preferences); this file is the reference migration.
ALTER TABLE `app_users`
  ADD COLUMN IF NOT EXISTS `view_preferences` TEXT DEFAULT NULL;
