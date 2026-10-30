# Spec · P1 — Shift Swap Requests Between Colleagues

Status: agreed (feature-opportunities round, Wave B step 2 of 3)
Effort band: Medium (~days) · Recommendation strength: Strong

## Scope

A doctor can offer one of their own shifts to another colleague from the schedule board. The request auto-executes when validation comes back clean and staffing limits hold; otherwise it lands as `pending` for a one-tap planner confirm/reject. Approval mode is a tenant setting (`auto_if_clean`, default) vs always-confirm. Single-shift swaps only in v1 (no multi-shift bundles). Same-workplace swaps only in v1.

Reason codes: fixed curated list (`personal_conflict`, `vacation_clash`, `illness`, `other`) + optional free-text note.

## Chosen variant (locked in rounds)

- Auto-approve iff no rule violations/warnings AND min-staffing holds after swap → else pending.
- Tenant setting controls approval mode; configurable later via AdminSettings.
- Shared storage with P5 open-shift claims (single table, see below).

## Data model

Migration `server/migrations/033_create_shift_requests.sql` (idempotent):

```sql
CREATE TABLE IF NOT EXISTS shift_requests (
  id CHAR(36) PRIMARY KEY,
  type ENUM('swap','claim') NOT NULL,
  from_shift_id INT UNSIGNED NOT NULL,          -- source position being moved/taken over
  target_doctor_id INT UNSIGNED NULL,           -- NULL for claim rows until claimed (P5)
  status ENUM('pending','approved','rejected','expired') NOT NULL DEFAULT 'pending',
  decided_by_user_id INT UNSIGNED NULL,         -- NULL while pending / on auto-decision
  reason_code VARCHAR(32),
  note TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resolved_at TIMESTAMP NULL,
  INDEX idx_sr_status_type (status, type),
  INDEX idx_sr_from_shift (from_shift_id)
);
```

Swap execution reuses the existing atomic batch path — no new write mechanism.

## Integration sketch

| Area | Touch point |
|---|---|
| API | New routes in `server/routes/schedule.ts`: `POST /api/schedule/swaps` (create), `GET /api/schedule/swaps?status=…` (list), `PATCH /api/schedule/swaps/:id` (planner decide). Zod-validate bodies; reject unknown fields. |
| Execution | On approve/auto-approve: build the same batch payload the placement module produces for a manual drop and run it through `server/routes/atomic.ts`. Candidate pre-check reuses verdicts from `src/components/schedule/placement/decide.ts` so board UX and request flow agree. |
| UI | Chip context menu entry "Tausch anbieten" in ScheduleBoard/Mitarbeiterplan → small dialog (colleague picker filtered to same workplace + active that week, reason code select, note field). Pending requests visible as badge on the affected chip. |
| Notifications | Push categories `swap_request` / `swap_decided` added to `public/sw.js` CATEGORY_CONTENT **and** synced in `server/utils/pushPreferences.ts`. Payload stays PHI-free per existing pattern (category string only; deep-link opens the schedule). Email notification reuses existing mail utility, addressed to counterparty + planner. |
| Audit | Swap create/approve/reject each produce one audit row via P4 hook (`action='swap'`, carries reason_code/note ref). Requires P4 landed first — wave order guarantees this. |

## Prior-art decision

No reusable OSS found (npm/GitHub search during research phase produced reference-only solver libraries with no request/workflow layer). Build own — ~90% of machinery (validation registry, atomic executor, push pipeline, notifications) already exists in-repo. No new dependency.

## Acceptance criteria

1. Shift owner can propose swap; non-owner gets 403. Only planner/admin role can decide pending requests (403 otherwise).
2. Clean validation + limits hold → status flips to `approved`, shift moved atomically, both parties notified. Any violation/warning or limit breach → stays `pending`; planner sees which rules fired.
3. Rejection leaves original assignment untouched; rejection is audited with decider identity.
4. Every state transition writes exactly one audit row with correct actor/action/reason_code.
5. Push payloads contain category strings only — asserted by test against generated payload shape.
6. Integration tests cover happy path, authz matrix, auto vs confirm mode switch, concurrent double-decision (second write rejected/no-op).

## Effort estimate

~3–5 dev days incl. tests (table+routes day 1, execution wiring day 2, UI+notifications day 3, hardening/tests day 4–5).

## Open questions left over

- Expiry policy for stale `pending` requests (proposed: TTL sweep job later, not v1).
- Cross-workplace swaps explicitly deferred — revisit if demand appears.
