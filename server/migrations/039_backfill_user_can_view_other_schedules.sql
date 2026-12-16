-- Migration: Grant "Dienste anderer Mitarbeiter sichtbar" to every regular account
-- Created: 2026-12-16
-- Feature: The visibility right `app_users.permissions.can_view_other_schedules`
-- starts granted for all non-admin accounts, so nobody loses the plan visibility
-- they already had. Only an explicit `false` revokes it.
--
-- Rows that already carry a value for the key are skipped, so an admin's
-- deliberate revocation survives a re-run. The runtime equivalent is the
-- `backfill_user_can_view_other_schedules` step in
-- `server/utils/masterMigrations.ts`, which the server applies on every startup.

UPDATE `app_users`
   SET `permissions` = JSON_SET(
         COALESCE(NULLIF(CAST(`permissions` AS CHAR), ''), '{}'),
         '$.can_view_other_schedules',
         CAST('true' AS JSON)
       )
 WHERE `role` <> 'admin'
   AND (`permissions` IS NULL
        OR JSON_EXTRACT(`permissions`, '$.can_view_other_schedules') IS NULL);
