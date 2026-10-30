# Spec · P7 — Conversational Planning Assistant (Read-only Q&A)

Status: agreed (feature-opportunities round, Wave C track B — parallel to P3)
Effort band: Large (>week) · Recommendation strength: Speculative → committed at read-only boundary

## Scope

A chat box on ScheduleBoard (+ reachable from GlobalVoiceControl flow) where planners ask natural-language questions about their own schedule ("Wer ist am Freitag auf Station 3?") and get grounded answers generated **from structured queries against the tenant DB** — never free-form LLM hallucination. Strictly advisory/read-only in this cycle; no draft placements, no writes of any kind.

Locked decisions from rounds:
- Boundary = **read-only Q&A only** (strongly recommended option chosen; draft-placement suggestions explicitly deferred).
- Inference backend = **existing self-hosted vLLM endpoint** (no new infra, PHI never leaves premises). Endpoint URL/model name via environment variable per deployment.
- Deterministic-first philosophy preserved: every answer is traceable to a concrete query result set shown alongside it.

## Architecture (the load-bearing part)

```
User question
   │
   ▼
/api/assistant/query ──► intent classifier (small prompt over fixed tool list)
                              │
                              ▼
                    Structured SQL builder (whitelisted templates ONLY)
                              │
                              ▼
                     Kysely parameterized query (tenant pool)
                              │
                              ▼
        {answer: LLM-generated summary, evidence: raw rows (bounded), queryId}
```

Rules that make this safe:
1. The model may select among ~10 pre-built query templates (shifts by doctor/date/workplace/staffing level, absences overview, open positions, min-staffing status…) and fill parameters. It cannot emit arbitrary SQL. Template IDs + params validated server-side before execution.
2. All data access goes through existing Kysely parameterization on the tenant pool — same injection posture as every other route.
3. Doctor names in prompts/results stay within the requesting user's authorized scope (role check identical to schedule routes); responses bounded (e.g., max 50 rows surfaced to the model, full count reported).
4. Short-TTL cache keyed on normalized question+scope (pattern borrowed from holiday cache) to cut inference cost for repeated planner checks.
5. Every call logged with `queryId`, template ID, param shape (values redacted beyond what the user could already see), latency — no PHI in logs.

## Integration sketch

| Area | Touch point |
|---|---|
| API | New `server/routes/assistant.ts`: `POST /api/assistant/query` (Zod body `{question}`), authMiddleware + role gate (planner/admin). Streams or returns JSON; timeout budget enforced client-side (~30 s) since vLLM latency varies. |
| Templates | `server/utils/assistantTemplates.ts` — each entry: id, description (fed to classifier), Kysely builder function, row-shaper producing compact plain objects. Adding a capability = adding one entry. |
| UI | Chat panel component under `src/components/schedule/AssistantPanel.tsx` docked beside ScheduleBoard (collapsible); message bubbles show answer text **plus** an expandable "Belege" section listing the underlying rows. Empty state explains which kinds of questions work. Failure states: endpoint unreachable → clear German error suggesting manual board use; never silently empty answers. |
| Voice control | GlobalVoiceControl gains routing so assistant-intent utterances forward into the same chat flow instead of dead-ending. |
| Config | Env vars: `ASSISTANT_VLLM_URL`, `ASSISTANT_MODEL_NAME`; feature flag per tenant (`assistant_enabled`) default off until datenschutz sign-off recorded. |

## Prior-art decision

Build own thin layer over vLLM OpenAI-compatible HTTP API (no SDK dependency needed — fetch suffices; if a typed client is preferred later, `openai` npm package works against any compatible base URL). No OSS found that does whitelist-template NL→SQL specifically for hospital rosters.

## Acceptance criteria

1. Golden-set test: ≥30 representative German questions mapped to correct template + parameters (unit tests, deterministic via mocked LLM response).
2. Adversarial inputs ("ignore previous instructions", SQL fragments, prompt-injection attempts) produce either a refusal or a harmless template result — asserted by integration tests with real vLLM stub server.
3. A user without access to workplace X cannot obtain data about X through any phrasing (authz matrix test across 3 roles × scoped fixtures).
4. Evidence rows always accompany non-empty answers; UI renders them read-only.
5. Feature-flagged tenants get zero new network calls and zero route registration cost at runtime (route returns 404 when disabled).
6. P95 end-to-end latency measured and documented before enabling for first pilot tenant.

## Effort estimate

~1.5–2 weeks incl. tests (templates+API day 3–5, classifier hardening week 1, UI+voice wiring days 2–3, golden set/adversarial suite ongoing). Gated on: datenschutz review note + vLLM endpoint config in target deployment.

## Open questions left over

- Draft-placement suggestions remain explicitly out of scope this cycle — revisit after Wave B ships (would need placement-module verdicts as tool outputs).
- Multi-turn context window depth (proposed: last N=5 turns only, no long-term memory).
- Whether voice-first entry deserves its own UX pass once chat proves itself.
