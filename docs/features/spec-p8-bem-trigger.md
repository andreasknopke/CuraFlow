# Spec · P8 — BEM Trigger After Prolonged Sick Leave (>6 Weeks)

Status: agreed (feature-opportunities round, Wave A step 3)
Effort band: Small (<day) · Recommendation strength: Strong (§285 SGB V statutory requirement flagged missing in internal gap analysis §6.11)

## Scope

When a doctor's continuous sick leave crosses the six-week mark, CuraFlow raises a task for HR/admin so the mandatory **BEM** (Betriebliche Eingliederungsmanagement) offer can be made — legally required under §285 SGB V after six consecutive weeks of incapacity within twelve months. Nightly scan of the central absence store creates one task per doctor×period until an admin marks it handled with an outcome note. Notification goes to HR/administrators only — never automatically to the affected person.

Locked decisions from rounds:
- Task store = **master DB beside the central absence store** (that's where MasterAbsences already reads from); surfaced as badge/banner in `src/master/pages/MasterAbsences.tsx` until resolved.
- Detection threshold: ≥42 calendar days continuous sickness (`Krank` positions), evaluated nightly; period key = `(doctor_ref, streak_start_date)` so re-sickening later creates a new task rather than reviving old ones.

## Data model

New master-DB migration `server/migrations/master_0xx_create_bem_tasks.sql`:

```sql
CREATE TABLE IF NOT EXISTS bem_tasks (
  id CHAR(36) PRIMARY KEY,
  doctor_ref VARCHAR(64) NOT NULL,          -- opaque reference into central employee store
  tenant_id INT UNSIGNED NOT NULL,
  streak_start DATE NOT NULL,               -- first day of the qualifying sick streak
  detected_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  status ENUM('open','handled') NOT NULL DEFAULT 'open',
  outcome_note TEXT NULL,                   -- e.g., "BEM-Angebot am … versendet" / "unter Schwelle entfallen"
  resolved_by_user_id INT UNSIGNED NULL,
  resolved_at TIMESTAMP NULL,
  UNIQUE KEY uq_bem_doctor_streak (doctor_ref, streak_start)
);
```

Idempotent by construction: unique key + `INSERT ... ON DUPLICATE KEY UPDATE id=id` on each nightly run means repeated scans never duplicate tasks.

## Integration sketch

| Area | Touch point |
|---|---|
| Job | New cron entry next to existing `tisowareCron` pattern in server startup: runs daily at fixed off-peak hour, iterates tenants' central absence data via dbProxy read path, computes current/ongoing sick streaks per doctor, inserts open tasks for newly-crossed thresholds. Failures logged with structured context (tenant ID, error class) and retried next night — no partial-state risk thanks to idempotency. |
| API | In `server/routes/master.js`: `GET /api/master/bemTasks?status=open`, `PATCH /api/master/bemTasks/:id` `{outcomeNote}` → sets handled/resolvedBy/at. Authz = master-admin role gate consistent with other master routes. |
| UI | MasterAbsences gains an amber banner when any open BEM tasks exist ("Offene BEM-Fälle: N") expanding to a list row per case: doctor name (master frontend already displays names under its authz regime), streak start date, days elapsed, "Erledigt markieren" action opening note dialog. Resolved cases remain visible filtered out by default. |
| Notifications | Optional email digest to configured HR/administrators listing newly opened tasks that night (reuses mail utility). No push notification category needed — this is admin-surface work; if added later it follows the PHI-free payload rule anyway. |

## Prior-art decision

Build own — statutory German-specific workflow; nothing reusable found. ~150 lines over existing cron/dbProxy/mail infrastructure. No new dependency.

## Acceptance criteria

1. Streak computation unit tests cover: exactly 42-day boundary (task created), 41 days (none), interruption by one non-sick day resets streak, re-sickness after recovery creates distinct task keyed to new streak start.
2. Running the job twice on same data produces zero duplicates (integration test asserting row count stable across double-run).
3. Only master-admin can resolve tasks; tenant-scoped users get 403/404 on all bemTask endpoints.
4. Outcome note required before status flips to handled (empty note rejected 422); resolved rows immutable afterwards except audit trail.
5. Nightly job failure leaves prior state intact and logs contain opaque IDs only (no patient/staff personal data in log output — asserted by review of logger calls).
6. Banner appears/disappears correctly as tasks open/resolve (component test against mocked endpoint responses).

## Effort estimate

~1–1.5 dev days incl. tests (streak logic+job half day, master route+UI quarter day, tests remainder).

## Open questions left over

- Whether the six-week window should also aggregate *non-consecutive* sickness within twelve months (§285 SGB V wording allows interpretation variants) — current spec uses continuous-streak reading; confirm with legal counsel before first production run and keep threshold configurable (`bem_threshold_days`) from day one so no migration is needed for either reading.
- Integration with actual BEM documentation workflows (external tools) explicitly out of scope — CuraFlow stops at "offer made / not applicable".
