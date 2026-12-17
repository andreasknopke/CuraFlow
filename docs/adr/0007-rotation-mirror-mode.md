# ADR-0007 — Rotation mirror mode materializes rows; the server sync owns their lifecycle

- **Status:** Accepted
- **Date:** 2026-11-14
- **Context:** `GLOSSARY.md` → Mirror mode (Spiegelmodus); `docs/features/TRAINING.md`; `server/utils/rotationMirrorPlan.ts`; `server/utils/rotationMirror.ts`; `server/routes/rotationMirror.ts`

## Decision

The Weiterbildungs-Rotationsplaner can be mirrored into the scheduler ("Spiegelmodus") with a tenant-wide
`SystemSetting` key `training_rotation_mirror`. When enabled, each rotation's workplace is materialized into
the scheduler as a real `ShiftEntry` row flagged `rotation_mirror = 1`, derived by a **pure planner**
(`planRotationMirrorRows`, `server/utils/rotationMirrorPlan.ts`) and reconciled by a **server sync**
(`syncTrainingRotationMirror`, `server/utils/rotationMirror.ts`).

The mirror rows are **materialized `ShiftEntry` rows, not a client-only overlay**:

- **Why materialize:** every consumer of the plan — the board, export, statistics, validation,
  ServiceStaffing, StaffPlan — reads `ShiftEntry`. Materialized rows are picked up everywhere with no
  special path. A client-only overlay would have to be re-implemented per consumer and would drift
  (nightly Tisoware import, multi-device, approval writes that never touch the browser).
- **Why the server owns the lifecycle:** the sync is the single source of truth. It is triggered
  server-side — rotation changes (`replaceTrainingRotationRange` in `server/routes/atomic.ts` and
  every `TrainingRotation` write through the registry), the `training_rotation_mirror` setting itself
  (`syncMirrorAfterSettingWrite`: enabling materializes, disabling deletes every mirror row), every
  `ShiftEntry` write through the registry (`server/repos/registry.ts`, reconciling the whole window
  for all doctors), the admin position rename, and a safety-net endpoint
  (`POST /api/rotation-mirror/sync`, window bounded to ≤ 3 years). The client never computes mirror
  rows; it only renders them.

## Displacement and removal semantics

A mirror row is **not** planned for a `(doctor, date, position)` when any of these hold:

- an **override** exists (`TrainingRotationMirrorOverride`) — the planner explicitly removed the chip;
- the doctor has a **manual** (non-mirror) shift that day (assigned elsewhere);
- the **cell** holds a manual shift by any doctor (manually belegt / displaced) **and the workplace
  is single-occupancy** — `allows_multiple` follows the frontend rule (`workplaceAllowsMultiple`:
  workplace flag overrides the category; built-in `Rotationen` defaults to `true`, custom categories
  to `true`), so multi-occupancy rotation workplaces keep the mirror row next to a manual colleague;
- the doctor has a **blocking absence** (tenant or central store) and the workplace does not allow
  absence overlap;
- the doctor is **unavailable** per the staffing plan / contract (`server/utils/staffingAvailability.ts`,
  a server port of the frontend `isDoctorAvailable`);
- the cell is **blocked** by a `ScheduleBlock`.

Removing the blocking cause (e.g. **un-Frei**) makes the next sync re-create the row, so the rotation
plan is always the fallback. The client treats mirror rows as derived data: `findOccupyingShift` and
`otherShiftsOnDate` in `src/components/schedule/placement/decide.ts` exclude them, so placing an absence
or a manual shift never deletes or confirms a mirror row — the sync does. The `checkShiftConflict`
sentinel (`server/repos/shiftEntryRepo.ts`) skips `rotation_mirror = 1` rows so a manual placement into
an occupied cell is not blocked.

**Override creation** happens only for a deliberate "remove from workplace": when a client delete removes
a `rotation_mirror = 1` row, the registry records an override so the sync does not re-create it.
Displacement and absence removals never create overrides (the mirror returns when the manual/absence row
goes away).

## Consequences

- The mirror lifecycle is server-owned and idempotent; the whole reconcile runs in one transaction with
  `SELECT … FOR UPDATE` on the existing mirror rows.
- Turning the mode off deletes every `rotation_mirror = 1` row (via the setting write trigger); turning
  it on materializes the current rotations.
- The `TrainingRotationMirrorOverride` table (migration `040`) is the only persistent memory of a
  deliberate removal; a rotation change clears the overrides for the affected doctor/window (the
  rotation is the new source of truth).
- Editing a mirror chip in place converts the row into a manual row (the registry resets
  `rotation_mirror = 0` when the previous row was a mirror), so the edit wins; the sync then
  re-derives only the tuples the manual row does not occupy.
- The reconcile window has no `today` lower bound: past days inside the rotation range are mirrored
  too, so historical plans stay consistent.
- Removing a central absence (un-Frei) restores the workplace: the central delete returns the deleted
  row so the registry trigger re-syncs the mirror.
