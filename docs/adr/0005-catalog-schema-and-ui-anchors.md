# ADR-0005 — The catalog publishes a schema it is validated against, and UI anchors are in scope

- **Status:** Accepted
- **Date:** 2026-11-02
- **Context:** ADR-0002 (artifacts, `ui` out of scope); ADR-0003 §4 (three projections); `src/pages.config.ts`; `server/catalog/schema.ts`; `scripts/catalog-lib.mjs`

ADR-0002 named three artifacts and rejected `ui` anchors. Both were correct at the time, one of them because of a fact that has since changed. This ADR closes both gaps.

## 1. `catalog.schema.json` is generated and enforced

ADR-0002 lists `catalog.schema.json` as one of the three artifacts. It was never produced, so the artifact set was two files and a promise. A schema nobody validates against is decoration, and this repository has already been through that failure mode (`docs/API.md`, the Postman collections).

The schema is therefore defined **once**, as a zod validator in `server/catalog/schema.ts`, and used three ways:

- `catalog:generate` writes `catalog.schema.json` from it.
- `catalog:check` validates the generated `catalog.json` against it — a failure is CI red.
- The published file and the enforced contract cannot drift, because both are derived from the same definition.

Zod is already a server dependency, so this adds nothing to the dependency graph.

The schema earns its place on things the TypeScript types cannot express: an `id` that is not `dot.separated.lowercase`, an empty `aliases` array, a `severity` outside `blocker | warning`, a `status` that is not one of the three, a `fact` outside the closed vocabulary. Types admit those; the catalog must not.

**Consequence:** a new fact name is a deliberate schema change, not a string that happens to typecheck. That is the point — the vocabulary is closed on purpose (ADR-0003).

## 2. `ui` anchors are in scope, gated against `pages.config.ts`

ADR-0002 rejected `ui` anchors for one stated reason: *"nothing would mechanically verify that an anchor still resolves or still does what it claims."*

That reason has expired. `src/pages.config.ts` exports a static `PAGES` registry, and `App.tsx` mounts each key as a real route `/{key}`. That is the same shape `declaredRoutes()` already reads for `endpoints[]`, so an anchor can be gated exactly like a route: read the registry as text, fail when a capability names a page that does not exist.

Therefore:

- `Capability.ui` is a **page key**, nullable. `Schedule`, not `/Schedule` and not a description.
- `catalog:check` fails if a `ui` names no declared page.
- `catalog.navigator.json` serves `id`, `label`, `aliases`, `module`, `ui`, `status` — the answer to *"where do I find this?"* and nothing else.
- `ui: null` is legitimate and reported, not failed: a capability with no page is a real gap, the same way `status: gap` is.

**Why a page key and not a URL.** A URL would let an entry point at any path, including ones that do not exist, and the check would degrade to "is this a string". A key from a closed registry is checkable by construction.

**Why not free-text instructions.** *"Open the schedule and drag the doctor onto the position"* is more useful prose and completely unverifiable. It would rot silently, which is the failure this whole ADR series exists to avoid.

## Consequences

- **Granularity stops at the page.** ADR-0002's second half still stands: a dialog opened purely by component state is not addressable. The navigator answers "which page", not "which button". Making it answer the latter requires deep-linkable dialog state in the frontend first.
- **A page rename is a breaking change for the catalog.** `catalog:check` fails until every capability pointing at the old key is updated. Intended: the alternative is a dead anchor.
- **The navigator projection is served over HTTP** at `GET /api/catalog/navigator` alongside the other two, on the same two credentials (ADR-0004). An in-process consumer may still import the artifact directly; the route exists for the frontend.
- **`pages.config.ts` becomes load-bearing.** It is now a source the gates read, like `server/index.ts` is for routes. Change its shape and `declaredPages()` must follow.
- **Breadth is still not the goal.** The catalog now holds 20 capabilities and claims 10 of 251 routes. That is inside ADR-0002's stated v1 target of 12–20, and the remaining 241 routes are recorded in the baseline that only ratchets down. Growing the catalog remains authoring work gated against real routes, not a bulk import.
