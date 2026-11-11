# Feature Shortlist Index — CuraFlow

Agreed via feature-opportunities rounds on 2026-10-30. Source report: [FEATURE-OPPORTUNITIES-REPORT.html](./FEATURE-OPPORTUNITIES-REPORT.html) (self-contained, opens directly in a browser). All eight proposals selected; sequencing locked in final round.

## Wave order (agreed)

| Wave | Order | Features | Rationale |
|---|---|---|---|
| **A** (~3 days, parallel-safe) | 1 → 2 → 3 | [P2 .ics feed](./spec-p2-calendar-feed.md), [P6 min-rest rule](./spec-p6-min-rest.md), [P8 BEM trigger](./spec-p8-bem-trigger.md) | All Small, zero interdependencies, three independent shippables. P2 = top recommendation, ship first. |
| **B** (Medium chain, strict order) | 1 → 2 → 3 | [P4 audit trail](./spec-p4-audit-trail.md) → [P1 shift swaps](./spec-p1-shift-swaps.md) → [P5 open shifts](./spec-p5-open-shifts.md) | P4 lands before any new writer exists so swap/claim writes are audited from their first commit. P5 hard-depends on P1's `shift_requests` table + approval setting. |
| **C** (Large, two tracks in parallel) | A ∥ B | [P3 time tracking ph. 1–2](./spec-p3-time-tracking.md) ∥ [P7 assistant Q&A](./spec-p7-assistant.md) | Separate files/modules, no shared migrations beyond numbering. Both gated externally: P3 Loga format pending customer confirmation; P7 needs datenschutz sign-off + vLLM endpoint config. |

Migration numbers reserved by this plan (current max: 032): 033 `shift_requests`, 034 calendar token, 035 `shift_audit_log`, 036 target hours, 037 `time_accounts`, 038 min-rest setting (+ one master-DB migration for `bem_tasks`). Adjust if waves slip relative to other work landing first.

## Key cross-cutting decisions (locked across all specs)

- **Shared request storage**: one tenant table `shift_requests(type='swap'|'claim')` serves P1+P5 — single mental model, one approval setting (`auto_if_clean` default vs always-confirm).
- **Audit choke point**: every plan write funnels through `server/routes/atomic.ts`; P4 hooks there once and covers P1/P3/P5 mutations automatically. Retention permanent, per-tenant tables only, compact structured payloads (no full JSON blobs).
- **PHI discipline unchanged**: push payloads stay category-string-only (`public/sw.js` ↔ `server/utils/pushPreferences.ts` must be kept in sync); audit stores opaque user IDs with client-side name resolution; BEM notifications go HR/admin only, never the affected person.
- **New dependency added exactly once**: `ical-generator@^11` (MIT) for P2 — justified in its spec per AGENTS.md rule. Everything else builds own over existing infrastructure.
- **Legal anchors documented inline**: ArbZG §5 (default 11 h rest), §285 SGB V (BEM after six weeks, threshold configurable from day one pending counsel confirmation of continuous-vs-aggregated reading).

## External gates blocking parts of Wave C

1. Customer answers on Loga import format / Personalnummern / Fehlzeiten-Codes (doc open questions Q1/Q3 in TIMETRACKING.md) → unblocks real Phase 4 export; scaffold returns 501 until then.
2. Datenschutz review note + `ASSISTANT_VLLM_URL`/model env vars configured in pilot deployment → enables P7 feature flag.

## Not decided yet (deliberately deferred, not forgotten)

- Stale-request TTL sweep job (shared by P1 pending swaps + P5 unclaimed offers).
- Per-workplace overrides for min-rest severity/value.
- "Änderungsverlauf" chip directly on ScheduleBoard cells (P4 nice-to-have).
- Draft-placement suggestions for P7 (needs placement verdicts as tool outputs — revisit post-Wave-B).
- Cross-workplace swap support (explicitly out of v1).
