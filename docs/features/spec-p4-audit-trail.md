# Spec · P4 — Plan-Change Audit Trail with Reason Codes

Status: agreed (feature-opportunities round, **Wave B step 1 of 3 — must land before P1/P3 writes exist**)
Effort band: Medium (~days) · Recommendation strength: Strong

## Scope

Every plan mutation funnels through `server/routes/atomic.ts` batch executor — hook there so every shift change is logged with actor, action, reason code, and a compact structured delta summary. Admin view + CSV export per tenant. Retention = permanent (no purge job), consistent with healthcare record-retention posture.

Locked decisions from rounds:
- Hook location: **single choke point at atomic.ts** (recommended option chosen).
- Payload shape: **compact structured fields only** — actor/action/delta size/summary of changed cells. No full before-after JSON blobs (keeps rows small, avoids PHI bloat in logs).
- Placement: **per-tenant tables only**; retention permanent, no scheduled purge.

Reason codes reuse P1's curated list plus planning-specific values (`correction`, `request_fulfilled`, `auto_fill`, `manual_adjustment`) — one shared enum module on both sides.

## Data model

Migration `server/migrations/035_create_shift_audit_log.sql`:

```sql
CREATE TABLE IF NOT EXISTS shift_audit_log (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  shift_id INT UNSIGNED NULL,              -- NULL for bulk ops without single-shift focus
  workplace_id INT UNSIGNED NULL,
  date DATE NULL,                           -- affected day, for fast range scans
  action VARCHAR(32) NOT NULL,              -- create/update/delete/move/month_close/swap/...
  actor_user_id INT UNSIGNED NOT NULL,      -- opaque ID, never name
  reason_code VARCHAR(32) NULL,
  payload_json JSON NULL,                   -- {cells:[{date,timeslotId,from,to}], count}
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_sal_date_actor (date, actor_user_id),
  INDEX idx_sal_action (action, created_at)
);
```

No indexes beyond these initially; add after observing real query patterns.

## Integration sketch

| Area | Touch point |
|---|---|
| Hook | In the atomic batch executor: after successful commit, derive audit entries from the applied diff (executor already knows old→new cell states). One row per logical operation, not per cell — `payload_json.cells[]` carries up to N changed cells, `count` field when truncated. Fire-and-forget insert inside same transaction where feasible; if it fails, log error but do not roll back the schedule write (audit must never break scheduling). |
| Reason capture | Batch payloads gain optional top-level `reasonCode` + `note`; UI surfaces it wherever a planner edits by hand ("Warum?" select, default `manual_adjustment`). AutoFill passes `auto_fill`. Swap flow passes its own code (P1 dependency direction works because P4 lands first). |
| API | `GET /api/admin/shiftAudit?from=&to=&actor=&workplace=` paginated; `GET /api/admin/shiftAudit/export.csv` streaming CSV export. Authz = admin/planner roles within tenant scope. |
| UI | New tab in AdminSettings area reusing existing Table components: filter bar (date range, actor, workplace, action), expandable rows showing changed-cell summary. German labels consistent with admin screens. |
| Privacy | Actor stored as user ID only; names resolved client-side at render time via existing staff lookup so raw logs stay PHI-light. No patient data ever enters this table. Document retention stance alongside `docs/datenschutz*` files. |

## Prior-art decision

Build own — generic audit libraries target ORM events and would fight Kysely's explicit SQL style plus multi-tenant pool routing. The hook is ~50 lines over infrastructure that exists. No new dependency.

## Acceptance criteria

1. Any shift mutation through atomic.ts produces exactly one audit row post-commit; direct non-batch writes (if any remain) are enumerated and either routed through the executor or explicitly exempted in code comment.
2. Audit insert failure does not fail the schedule write (tested with injected DB error on the audit statement).
3. Filter queries respond <500ms on a seeded month of realistic volume (integration test fixture).
4. CSV export matches filtered view content exactly; headers stable for downstream import.
5. Non-admin role gets 403 on both endpoints; cross-workplace scoping respected per tenant permissions model.
6. Payload contains no free-text note longer than bounded length; notes > limit truncated server-side.

## Effort estimate

~3–4 dev days incl. tests (hook+table day 1, reason-code plumbing into placement/AutoFill day 2, admin UI+export day 3, hardening/tests day 4).

## Open questions left over

- Whether to surface an "Änderungsverlauf" chip directly on ScheduleBoard cells later (nice-to-have, deferred).
- Retention review if tenants request deletion rights beyond GDPR erasure handling (out of v1 scope).
