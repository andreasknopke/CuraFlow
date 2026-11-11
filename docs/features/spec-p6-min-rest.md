# Spec · P6 — Minimum Rest Between Shifts Rule

Status: agreed (feature-opportunities round, Wave A step 2)
Effort band: Small (<day) · Recommendation strength: Speculative (no demand signal yet — kept because cheap and legally grounded)

## Scope

New validation rule enforcing a configurable minimum rest gap between end of one shift and start of the next per doctor/day pair. Default **11 hours** (§5 Arbeitszeitgesetz — uninterrupted rest mandate in Germany), tenant-configurable later per workplace. Severity = **warn-only initially**; block-capability designed but off by default so existing plans don't suddenly turn red-blocked overnight.

Locked decisions from rounds:
- Warn-only initial severity; configurable warn/block later (schema supports it now, UI toggle comes when needed).
- Default value 11h tied to ArbZG §5 as documented rationale in admin settings copy.

## Data model

Migration `server/migrations/038_add_min_rest_setting.sql`:

```sql
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS min_rest_minutes INT DEFAULT 660; -- 11h, NULL-safe read with COALESCE(…, 660)
```

Single global-per-tenant column first; per-workplace override is an additive follow-up if demanded (column shape leaves room for a child table without migration rewrite).

## Integration sketch

| Area | Touch point |
|---|---|
| Rule module | New `src/components/validation/rules/MinRestRule.ts` + registration in rules index alongside the existing 9-rule registry. Emits standard `RuleViolation{ruleId:'min-rest', severity, message, shiftIds}` like siblings. |
| Computation | For each doctor, sort their shifts chronologically across consecutive days; compute `nextStart − prevEnd`. Must handle `spans_midnight` slots correctly (end time may be after calendar midnight → use absolute timestamps, not date+timeslot arithmetic). Gap < threshold → violation listing both affected cells. |
| AutoFill cost | Add penalty term to placement cost function proportional to shortfall below threshold, so auto-fill prefers compliant placements even while the rule only warns on manual edits. |
| Admin UI | Toggle + numeric input in AdminSettings ("Minimale Ruhezeit nach Schichtende", minutes or h:m display, helper text citing ArbZG §5). Persist via existing tenant-settings route pattern. |

## Prior-art decision

Build own — this is ~40 lines over the existing rule interface; no library worth adopting for a single interval-gap check. No new dependency.

## Acceptance criteria

1. Unit tests cover: same-day back-to-back, cross-midnight span followed by early morning shift, exactly-at-threshold boundary (no false positive at == limit), multi-shift chains where only one gap violates.
2. Violation appears in board validation overlay and blocks nothing in warn mode (severity asserted in test output).
3. AutoFill demonstrably avoids sub-threshold gaps when alternatives exist (fixture-based integration test comparing chosen vs rejected candidates' costs).
4. Setting change takes effect without redeploy (read from tenant row per evaluation); invalid values (< 0 or > 72h) rejected server-side with 422.
5. German user-facing message names both involved dates/timeslots clearly enough that a planner can act without opening details.

## Effort estimate

~1 dev day incl. tests (rule+registration half day, admin setting quarter day, tests quarter day).

## Open questions left over

- Per-workplace overrides deferred until any tenant actually asks.
- Whether rest should also apply around absence→shift transitions (e.g., sick leave ending mid-week) — out of v1 scope, needs product call.
