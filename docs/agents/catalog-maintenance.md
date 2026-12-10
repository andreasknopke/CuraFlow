# Catalog maintenance

How an agent keeps the capability catalog true when the code it describes changes.

The catalog is **authored, not derived**. `server/catalog/capabilities.ts` states what exists (its rules, permissions, routes), and `server/catalog/guide.ts` states which clicks get there. The `server/catalog/generated/` artifacts are produced from those two sources by `npm run catalog:generate`. Nothing regenerates them automatically and nothing edits the source on your behalf — a code change that contradicts the catalog surfaces as a `catalog:check` failure, and *you* decide which side of the catalog/code boundary is right.

Why this matters: the Ticketsystem, the in-app assistant, and the ticket-analysis agent all consume the generated artifacts (see `docs/integration/ticketsystem-target-flow.md` and ADR-0003). A catalog that drifts from the code hands every one of them a wrong answer.

## Workflow

1. Run `npm run catalog:diagnose`.
2. For each `violations[]` entry, read `tier` and act accordingly:
   - `deterministic` — one correct fix, already a command. Run it.
   - `decision` — the direction of truth is ambiguous. **Ask the user which resolution to take; never pick one silently.** The `resolutions[]` array already enumerates the legal moves, so offer them as a choice.
3. After any source edit, re-run `npm run catalog:generate`, then `npm run catalog:diagnose` until clean.

## Tiers

### `deterministic` — regenerate, don't decide

The derived files are stale; there is exactly one correct result and it is a command.

| Gate | Command |
|---|---|
| `artifact: generated files match committed files` | `npm run catalog:generate && npm run catalog:review` |
| `e2e: generated browser specs match the catalog` | `npm run catalog:e2e:generate` |
| `route: the baseline only ratchets down` | `npm run catalog:baseline:prune` |

Safe to run unattended: these recompute derived artifacts from a self-consistent source and cannot introduce a false claim.

### `decision` — ask, never assume

The catalog and the code disagree, and either side could be wrong. The safest move is the one that records the disagreement, not the one that makes CI green fastest.

Hard rule: **do not edit `capabilities.ts` or `guide.ts` to match the code without the user's say-so.** A dropped `requiredPermission`, a narrowed `tenantScope`, or a deleted `ui` anchor is exactly the kind of regression the gate exists to catch. Deleting the catalog's claim to make the error go away is data loss, not a fix.

Common cases and the question to ask:

- **`route: every endpoints entry names a declared route`** — "the catalog cites a route that no longer exists. Fix the catalog, restore the route, or revert the change?"
- **`route: no newly unclaimed route appeared`** — "a route was added that no capability claims. Document it, baseline it, or revert?"
- **`permission: requiredPermission is a PERMISSION_KEYS value`** — "the catalog cites a permission key that was renamed/removed. Which is right?"
- **`ui: every control named in a guide step exists on screen`** — "a guide step cites a label or icon that no longer exists. Reword the step, restore the UI, or revert?"
- **`status: verified capabilities have not outlived their sources`** — "a verified capability's source moved. Re-verify it (bump `verifiedAt`) or drop it to draft?" Do **not** bump `verifiedAt` unless the described surface genuinely still holds — see the `shift.assign` re-verification for the pattern of checking that.

A `decision` failure with a `resolutions` entry that carries a `command` (e.g. `npm run catalog:baseline`) still requires the user's choice first: the command records the route as *unclaimed*, which is a decision about coverage, not a mechanical refresh.

## The source of truth

- `server/catalog/capabilities.ts` — capabilities, preconditions, effects, permissions, routes, `ui` anchors
- `server/catalog/guide.ts` — chatbot navigation steps (German, one action per step; `{{button:…}}` / `{{tab:…}}` / `{{menu:…}}` / `{{icon:…}}` cite real UI, `**…**` cites a page)
- `src/components/validation/rules/index.ts` — the rule registry every `ruleId` must resolve to
- `src/pages.config.ts` — the page keys every `ui` anchor must resolve to
- `server/utils/permissions.ts` — the `PERMISSION_KEYS` every `requiredPermission` must resolve to

Everything under `server/catalog/generated/`, `docs/catalog-review.md`, and `e2e/specs/catalog/` is derived. Regenerate, never hand-edit.

## Commands

```
npm run catalog:check          human-readable gate report
npm run catalog:diagnose       machine-readable, tiered report (catalog-violations.json)
npm run catalog:generate       regenerate generated artifacts
npm run catalog:review         regenerate docs/catalog-review.md
npm run catalog:e2e:generate   regenerate the browser specs
npm run catalog:baseline       record currently-unclaimed routes
npm run catalog:baseline:prune drop baseline routes that are now claimed
```

## Verifying a fix

After any change, run `npm run catalog:diagnose` and expect `{ "ok": true }`. Only then consider the task complete — the same bar `AGENTS.md` sets for lint/typecheck/tests.
