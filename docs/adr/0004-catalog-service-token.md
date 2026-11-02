# ADR-0004 — A machine consumer authenticates with an opaque catalog service token

- **Status:** Accepted
- **Date:** 2026-11-02
- **Context:** ADR-0002; ADR-0003; `server/routes/catalog.ts`; `server/routes/auth.ts`; `docs/integration/ticketsystem-target-flow.md` §7

## Decision

`GET /api/catalog`, `/flow` and `/index` accept **two** credentials:

- a **session JWT**, exactly as every other non-auth route does — a human reading the catalog;
- an **opaque service token** from `CATALOG_SERVICE_TOKEN` — the machine consumer in Ticketsystem.

The service token is honoured **only by this router**. It is compared in constant time against fixed-length digests, and it is ignored when absent or shorter than 32 characters. An ignored token leaves the JWT path untouched, so a misconfiguration degrades to "no machine access" rather than to "no access".

Rotation is deliberate and manual: change the variable in CuraFlow, then in Ticketsystem.

## Why a session JWT cannot be the answer

`TOKEN_EXPIRY` is `24h`. Setting one in the consumer's environment works for a day and then fails with a `401` that looks like a broken integration. The failure is silent — nothing runs at the moment it expires — so the operator discovers it whenever the next target workflow is generated, which may be days later.

That is not a configuration mistake to be corrected by pasting a fresher token. It is a shape mismatch: a session credential models a human who logs in, and the integration has no human.

## Why not the alternatives

- **A long-lived JWT (for example 365 days).** No producer code change, which is its only advantage. It is signed with `JWT_SECRET`, so it is accepted by `authMiddleware` on *every* endpoint — a catalog credential would also open `/api/admin`, `/api/db` and the tenant database proxy. Scoping it would require a new claim plus a rejection rule in `authMiddleware`, which is more moving parts than a separate token. Rotation also means minting, not editing an env var.
- **An unauthenticated catalog endpoint.** The catalog holds no PHI and is identical for every tenant, so the exposure is small. It is still a deliberate exception to `AGENTS.md` — *every endpoint except the auth routes verifies a JWT* — and a public write-free endpoint still discloses the product's capability gaps (`status: "gap"`) to anyone who asks. The exception buys nothing the token does not.
- **A database-backed API-key table.** The correct answer at the second machine consumer: hashed keys, per-key revocation, an admin surface. With exactly one consumer and no revocation requirement yet, it is a migration, a table and a UI in exchange for a property nobody has asked for.

## Consequences

- **The token is a credential, not configuration.** Never logged, never returned by the diagnostic endpoints, never placed in a URL.
- **Minimum length is enforced, not documented.** A 6-character secret in production is a real risk; ignoring it is safer than accepting it.
- **Scope is the router, not a role.** Any route added to `server/routes/catalog.ts` inherits the service token. Keep that file to catalog reads.
- **The consumer still needs the token refreshed on rotation.** That is a two-place deploy, and the reason the token is documented in both repositories rather than only here.
- **Revisit at the second consumer.** At that point an API-key table stops being speculative and becomes the cheaper mechanism.
