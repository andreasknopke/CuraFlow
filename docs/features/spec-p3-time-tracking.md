# Spec · P3 — Ship Time Tracking Phases 1–2 (+ Loga Scaffold)

Status: agreed (feature-opportunities round, Wave C track A)
Effort band: Large (>week) · Recommendation strength: Worth exploring → committed (tied to live sales opportunity)

## Scope

Execute the already-documented roadmap from [TIMETRACKING.md](./TIMETRACKING.md): Phase 1 (Basis-Zeiterfassung), Phase 2 (Zeitkonten & Abschluss), and a gated **scaffold** of Phase 4 (Loga export interface) whose format work stays blocked on customer confirmation. Master-frontend aggregation (Phase 3 of the doc) ships as far as needed by month-close UX, not full KPI dashboard scope.

Locked decisions from rounds:
- Depth = all three phases **+ Loga export scaffolding pending customer format**.
- Month close/reopen authority = **master-admin only**; tenant admins see locked state but cannot reopen. Server-side enforcement (per doc risk row "Monatsabschluss-Sperre umgehbar").
- Capture mechanics stay exactly as documented: manual Kommt/Geht booking mask (`start_time`/`end_time` on existing `shift_entries`). GPS/mobile time clock explicitly out of scope (already excluded in doc §Out-of-scope).

## Chosen variant (locked in rounds)

Phases executed strictly in doc order; each phase independently shippable:

| Doc phase | Content | This cycle? |
|---|---|---|
| 1.1 Soll-Stunden pro MA | `doctors.target_hours_per_week DECIMAL(4,1)` + UI im Mitarbeiter-Dialog | ✅ |
| 1.2 Soll/Ist-Vergleich | Extend WorkingTimeReport with Soll calc (`target × Arbeitstage/5 × VK-Anteil`) + Ampel (±10%) | ✅ |
| 1.3 Manuelle Buchungsmaske | Kommt/Geht editing on shift entries | ✅ |
| 1.4 Monatsübersicht mit Delta | Per-doctor monthly delta view | ✅ |
| 2.1–2.5 Zeitkonten | `time_accounts` table, auto balance, month-close workflow, carry-over, period lock | ✅ |
| 3.x Master-Frontend | Cross-tenant endpoints via dbProxy pattern; enough for close approval flow | partial |
| 4.x Loga-Schnittstelle | Route stub + mapping-table schema only; real format after customer answers open questions Q1/Q3 | scaffold only |

## Data model (migrations continue at 036+ — P1/P2 take 033/034, P8 takes one master migration)

```sql
-- 036_add_target_hours_to_doctors.sql
ALTER TABLE Doctor ADD COLUMN IF NOT EXISTS target_hours_per_week DECIMAL(4,1) DEFAULT NULL;

-- 037_create_time_accounts.sql
CREATE TABLE IF NOT EXISTS time_accounts (
  id CHAR(36) PRIMARY KEY,
  doctor_id INT UNSIGNED NOT NULL UNIQUE,
  year SMALLINT NOT NULL,
  month TINYINT NOT NULL,
  target_minutes INT DEFAULT 0,      -- Soll-Minuten
  actual_minutes INT DEFAULT 0,      -- Ist-Minuten
  balance_minutes INT DEFAULT 0,     -- Ist - Soll
  carry_over INT DEFAULT 0,          -- Vortrag aus Vormonat
  total_balance INT DEFAULT 0,       -- balance + carry_over
  is_closed TINYINT(1) DEFAULT 0,    -- Monatsabschluss erfolgt
  closed_by_user_id INT UNSIGNED NULL,
  closed_at TIMESTAMP NULL,
  INDEX idx_ta_doctor_period (doctor_id, year, month)
);
```

Loga scaffold adds a `loga_mapping` placeholder table **only** once the customer confirms CSV/XML/API shape — do not pre-build against an unknown format.

## Integration sketch

| Area | Touch point |
|---|---|
| API | New routes in `server/routes/staff.ts` or dedicated `server/routes/timeTracking.ts`: booking mask writes, per-period account read, close/reopen endpoint (`POST /api/timeAccounts/:id/close`, `/reopen`) with role gate = master-admin token check. All Zod-validated. |
| Computation | Extend `src/components/statistics/WorkingTimeReport.tsx` interval-merge logic with Soll term; keep computation server-side where it feeds `time_accounts` so UI and stored balances can't drift. |
| Month-close workflow | Close computes final `actual_minutes`, freezes period (writes rejected on closed rows — enforced in route layer), carries `total_balance` into next month's `carry_over`. Reopen resets derived fields but preserves audit trail via P4 hook. |
| Master frontend | Extend `src/master/pages/MasterTimeTracking.tsx` (~195-line scaffold): cross-tenant list of open/closed periods via dbProxy pattern, approve/close action for master-admins. |
| Audit | Every close/reopen/book-correction after close-attempt → audit row through P4 hook (`action='month_close'/'booking_correction'`). |

## Prior-art decision

No reusable OSS found for hospital-specific Zeitkonten/payroll-accounting flows (generic time-tracking apps don't model VK-Anteil-weighted Soll). Build own on existing infrastructure — no new dependency. ExcelJS already present for Phase 3.x export later.

## Acceptance criteria

1. Per-doctor monthly report shows Soll/Ist/Delta with Ampel thresholds exactly as documented (±10% yellow band).
2. Kommt/Geht edits recompute affected day/week/month aggregates deterministically (unit tests with fixed fixtures incl. overlapping intervals and spans_midnight entries).
3. Closing a month: balance frozen, carry-over propagated to following month, further bookings in that period return 409 from server side (not just disabled UI).
4. Only master-admin tokens succeed on close/reopen; tenant admin gets 403 (integration test matrix).
5. Loga stub returns 501 "format pending customer confirmation" until mapping table exists — never partial/guessed output.
6. ≥80% coverage on all new modules; critical path (balance math + close lock) ≥95%.

## Effort estimate

~3–4 weeks total matching doc estimates (Phase 1: 2–3 wks, Phase 2: 2–3 wks, overlap allowed since same files); Loga scaffold ~half day once format confirmed separately. Tied to live sales opportunity — sequence Wave C start against the customer conversation about their Loga import questions (doc §Offene Fragen Q1/Q3).

## Open questions left over (from doc, still blocking full Phase 4)

- Loga import format (CSV/XML/API)? Which Lohnarten?
- Personalnummer systematik vorhanden?
- Fehlzeiten-Codes-Mapping an Loga?
- Gleitzeitregeln: Kappungsgrenzen / Verfallsfristen für Überstunden?
- Arbeitszeitmodelle: nur Gleitzeit oder auch Schichtdienst mit Zuschlägen?
