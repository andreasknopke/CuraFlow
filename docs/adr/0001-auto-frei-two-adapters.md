# ADR-0001 — Auto-Frei is owned twice, once per tier, pinned by one table

- **Status:** Accepted
- **Date:** 2026-09-09
- **Context:** `GLOSSARY.md` → Auto-Frei; `src/utils/autoFrei.ts`; `server/utils/sharedShiftTenantRules.ts`

## Decision

Auto-Frei ("autom. Freizeitausgleich": the generated `Frei` on the next working day after a shift on an `auto_off` workplace) has **two adapters over one specification**:

- **Frontend adapter** — `src/utils/autoFrei.ts`. The single owner for the client: `isAutoFreiSource`, `getAutoFreiDate`, `findAutoFreiToCleanup`, `planAutoFreiPlacement`. `ShiftValidator` and the hooks delegate to it; they no longer re-derive the rule.
- **Server adapter** — `server/utils/sharedShiftTenantRules.ts` (`getSharedShiftAutoFreiDate`) plus `ensureTenantAutoFreiEntry` in `server/routes/groups.ts`, which writes the generated entry for cross-tenant pool shifts.

The two implementations must agree. They are pinned by the **same test table** (regular day, Friday→Saturday, Saturday→Sunday, public holiday) in `src/utils/__tests__/autoFrei.test.ts` and `server/__tests__/sharedShiftTenantRules.test.js`.

## Why not one shared module

`server/tsconfig.json` has `rootDir: "."` and the server imports nothing from `src/`; the frontend build does not compile `server/`. A shared package would require a new workspace, a build step, and a dual-consumer tsconfig — infrastructure work with no behavioural payoff. Two adapters over one table is the cheaper seam, and it is a *real* seam: the rule genuinely varies in transport and in holiday input (a `Set<string>` on the server, a callback in the client).

## Consequences

- Changing the auto-frei rule means changing **both** adapters and the shared test table. A future architecture review must not propose "delete the duplicate"; the duplication is deliberate and pinned.
- The `auto_off == null → category 'Dienste'` fallback is **not** part of the specification. It was a deploy-window workaround; `GET /api/groups/visible-shifts` always serialises `auto_off: Boolean(...)`, so the fallback was dead and was removed (commit `475a533`).
- A generated entry is recognised by its note (`Autom.` / `Freizeitausgleich`), never by position alone, so a manually booked `Frei` is never deleted.
- If the rule ever grows a third consumer (e.g. a second server path), revisit this ADR: at three adapters, a shared spec package starts to pay for itself.
