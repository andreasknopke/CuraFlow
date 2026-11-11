# Spec · P5 — Open-Shift Claim Board for Uncovered Positions

Status: agreed (feature-opportunities round, Wave B step 3 of 3 — **hard dependency on P1**)
Effort band: Medium (~days) · Recommendation strength: Worth exploring

## Scope

Positions that fall below staffing minimums become visible as claimable open shifts. Any eligible doctor can claim one from a dashboard card or dedicated page; claims execute through the same `shift_requests` table and approval setting as swaps (`auto_if_clean`). Full visibility version chosen in rounds: push notification on new open shift **+** MyDashboard card **+** dedicated page.

Locked decisions from rounds:
- Storage = shared `shift_requests` table with `type='claim'`, `target_doctor_id NULL` until claimed (single-table decision taken jointly with P1).
- Approval semantics identical to swaps: clean validation → auto-assigned; violations/warnings → planner confirms one tap. One mental model across both features.

## Data model

No new tables — reuses migration 033 from P1. A claim row is created when an uncovered position is first detected (dedup by `(from_shift_id)` while status pending/approved); detection runs lazily on schedule reads rather than via cron, so no background job machinery needed in v1.

```sql
-- derived view logic lives in query layer, not schema:
-- open positions = cells where assigned count < StaffingMinimumsRule requirement
--                  AND no existing pending/approved claim row for that cell
```

## Integration sketch

| Area | Touch point |
|---|---|
| Detection | New service function `server/utils/openShifts.ts`: given workplace+date range, compare assignments against the same data source `StaffingMinimumsRule` consumes (no duplicated rule math). Returns `{cellKey, requiredCount, filledCount, gap}` list. |
| API | In `server/routes/schedule.ts`: `GET /api/schedule/openShifts?workplace=&range=` (any authenticated tenant user), `POST /api/schedule/claims` (create claim row, run placement verdict), `DELETE /api/schedule/claims/:id` (retract own pending claim only). Zod-validated. |
| Execution | Approved/auto-approved claim inserts the claiming doctor into the cell via atomic batch path — same executor as manual drops and swaps, so audit + notifications come free. |
| UI | Dedicated page `src/pages/OpenShifts.tsx` (route entry in App router): grouped-by-day list, each item shows timeslot label, workplace short name, "Annehmen" button with optimistic state. MyDashboard gets a compact card ("Offene Schichten diese Woche") linking there. Empty state: positive framing ("Alles besetzt 🎉"). |
| Notifications | Push category `open_shift` added to `public/sw.js` CATEGORY_CONTENT **and** synced in `server/utils/pushPreferences.ts`; fired once per newly-detected open position (deduped by cell key within notification window). Payload PHI-free per pattern. |
| Audit | Claim create/retract/approve → audit rows through P4 hook (`action='claim'`). |

## Prior-art decision

Build own over existing infrastructure — no OSS found covering staffing-minimum-derived claim flows. No new dependency.

## Acceptance criteria

1. Open-shift list matches StaffingMinimumsRule output exactly for seeded fixtures (property test: mutate one assignment → list updates accordingly).
2. Two doctors racing to claim the same single-gap cell: first wins atomically, second receives 409 with clear message; no double-fill possible even under concurrency (integration test).
3. Auto mode: clean claim assigns immediately + notifies both parties; confirm mode leaves planner badge until decided.
4. Retracting an approved claim reverts the assignment through the normal write path (audited) rather than deleting history.
5. Push payload contains category string only (test asserts shape); dedupe prevents repeat pushes for unchanged gaps.
6. Non-planner users cannot see other users' claims beyond their own status on that cell.

## Effort estimate

~3–4 dev days incl. tests (detection service day 1, routes+execution day 2, pages/dashboard card day 3, hardening/tests day 4). Sequenced directly after P1 since table, approval setting, and notification plumbing are shared.

## Open questions left over

- Whether planners can pre-mark cells as "not offerable" (e.g., seniority-restricted positions) — deferred, likely v2 flag column.
- Expiry of unclaimed offers (TTL sweep job) — same deferral as P1 pending requests.
