# Spec · P2 — Personal Calendar Feed (.ics)

Status: agreed (feature-opportunities round, Wave A step 1 — **top recommendation / ship first**)
Effort band: Small (<day) · Recommendation strength: Strong

## Scope

Each user gets a personal, read-only iCal feed containing their shifts and absences (vacation/sick positions rendered as busy events). Half-day absence types are not supported yet (no data model support today); public holidays excluded. The token is opaque, revocable from MyDashboard, and the URL carries no PHI.

## Chosen variant (locked in rounds)

- Content: shifts **+ absences** (Urlaub/Krank), half-days out, holidays out.
- Ownership: strictly personal — token maps 1:1 to app_user; no sharing feature.
- Revocation: regenerate/invalidate token from MyDashboard card.

## Data model

Migration `server/migrations/034_add_calendar_token_to_app_users.sql`:

```sql
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS calendar_token CHAR(36) NULL UNIQUE;
```

Token = random UUIDv4 via existing crypto util (`crypto.randomUUID()` or server/utils/crypto.ts equivalent). Regeneration replaces the old value instantly (old link dies). No separate table needed.

## Prior-art decision

**Adopt `ical-generator` v11.1.3 (MIT)** — https://www.npmjs.com/package/ical-generator . Active maintenance, drop-in API, handles DTSTART/DURATION, timezone folding, RFC 5545 text escaping. Justification per AGENTS.md dependency rule recorded here: small attack surface, MIT-compatible with this project's license, eliminates hand-rolled edge cases (midnight spans, escaping). Single new runtime dep on the server side only.

## Integration sketch

| Area | Touch point |
|---|---|
| Endpoint | `GET /api/calendar/:token.ics` — public route (no JWT) but gated by token lookup → 404 for unknown/expired tokens (do not distinguish "invalid" vs "revoked"). `Content-Type: text/calendar`, ETag + `Cache-Control: private, max-age=900`. Rate-limit using the same limiter config pattern as auth routes since it is unauthenticated-by-design via opaque token. |
| Generator | New `server/utils/icsFeed.ts`: loads user's shift_entries + absence positions for next N days (default 60, cap 365), maps to events. Shifts: one event per timeslot run; `spans_midnight` slots become an event ending after midnight (DURATION-based). Absences: all-day busy events labeled generically ("Abwesenheit – Urlaub", "Abwesenheit – Krank") — owner-private feed so type label OK, never reason/detail text. |
| UI | Copy-link card in `src/pages/MyDashboard.tsx`: generate button (first use creates token), copy-to-clipboard of full URL, revoke/regenerate action with confirm dialog. German microcopy consistent with dashboard. |
| Tests | Unit: ICS output shape incl. midnight-span split and umlaut escaping. Integration (supertest): valid token returns 200 + VCALENDAR; revoked token 404; malformed token format 404; response contains no fields beyond mapped shifts/absences. |

## Acceptance criteria

1. Feed imports cleanly into at least Google Calendar and Outlook desktop (manual smoke test once before release).
2. Revoking a token makes the previous URL return 404 immediately.
3. Events carry correct local-time start/end across DST transitions within the horizon window.
4. No PHI in URLs, logs, or error responses (asserted in tests).
5. Unknown/malformed tokens are indistinguishable (same status, same timing class).

## Effort estimate

~1 dev day incl. tests (endpoint+generator half day, MyDashboard card quarter day, tests/smoke quarter day).

## Open questions left over

- Client-specific quirks (e.g., some clients dislike DURATION without DTEND) resolved during the manual import smoke test; fallback = emit both DTSTART/DTEND always.
