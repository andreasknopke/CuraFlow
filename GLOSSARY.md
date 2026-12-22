# CuraFlow — Domain Glossary

Developer and AI-assistant glossary. These terms name the domain concepts and the seams of the codebase; use them in code, comments, and discussion. Started 2026-09-01 during the architecture review that deepened shift validation.

For "where does X live?" start with [docs/agents/codemap.md](docs/agents/codemap.md) — it maps features to files, symbols, and traps before you grep.

## Core domain

- **Shift plan (Dienstplan)**: per-tenant grid of shifts, indexed by doctor × date × workplace position.
- **Shift (Dienst)**: one placement of a doctor at a workplace position on a date. Pool/shared shifts are cross-tenant copies.
- **Workplace (Station/Arbeitsplatz)**: a ward or work area with positions; carries required, excluded, discouraged, and optional qualifications.
- **Position (Position)**: the role label on a shift (e.g. "Früh", "Spät", "Frei", "Krank", "Nicht verfügbar").
- **Absence (Abwesenheit)**: illness, vacation, or unavailability represented as a shift with an absence position. Cross-tenant copies live in the **central absence store**.
- **Wish (Wunsch)**: a doctor's requested day/service; auto-approved when a schedule action matches it, reverted when undone.
- **Float pool (Springerpool)**: doctors without a fixed ward; droppable onto any ward cell.
- **Rotation**: recurring assignment patterns that can conflict with new placements (cross-tenant aware).

## Qualification & training

- **Qualification requirements**: workplaces declare required/excluded/discouraged/optional qualification IDs; doctors carry qualification IDs.
- **Training mode (Ausbildungsmodus, setting `qualification_training_mode`)**: tenant toggle. An unqualified doctor may occupy a position if a qualified colleague is present; the placement then carries a **supervisor override**.
- **Mirror mode (Spiegelmodus, setting `training_rotation_mirror`)**: tenant toggle that mirrors the Weiterbildungs-Rotationsplaner workplaces into the scheduler as materialized `ShiftEntry` rows (`rotation_mirror = 1`). The rotation plan stays the source of truth: a server sync derives the desired rows and reconciles them, triggered by rotation changes, the setting itself (enabling materializes, disabling deletes), any `ShiftEntry` write, and a safety-net endpoint. A mirror row is not planned when an override exists, the doctor is manually assigned / has a blocking absence / is unavailable, or the cell is manually occupied (single-occupancy workplaces only, per `allows_multiple`) or blocked; removing the cause (e.g. un-Frei) re-creates it. Editing a mirror row converts it to a manual row. Owner: `server/utils/rotationMirrorPlan.ts` (`planRotationMirrorRows`, pure planner) and `server/utils/rotationMirror.ts` (`syncTrainingRotationMirror` reconcile, `createMirrorOverride`, `syncMirrorAfter*` triggers). See ADR-0007.

## Shift placement (deepened 2026-09; placement module 2026-10)

- **Shift validation (`ShiftValidator`)**: the single owner of placement rules. A rule registry (9 rules, each producing `RuleViolation { ruleId, severity, message, shiftIds }`) evaluated by `validate()`.
- **Placement verdict**: the structured result of validation — `violations[]` plus optional `supervisorOverride` and `removableAbsence` facets. `blockers`/`warnings` string arrays are derived views, kept for the override dialog.
- **Supervisor override**: verdict facet naming the qualifying colleague present when training mode allows an unqualified placement.
- **Removable absence**: verdict facet naming the blocking "Nicht verfügbar" shift that the user may remove to proceed.
- **Placement primitives**: pure predicates (`isQualified`, `isExcluded`, training-mode second-occupancy evaluation) shared by validator rules, the auto-fill engine, the cost function, and cell renderers. One definition, no drift.
- **Placement settings**: pure parsers over tenant system settings (absence blocking rules, training mode, absence blocking positions) — the single source of parsed placement configuration.
- **Auto-fill**: deterministic suggestion engine. A deliberately reduced eligibility model (no timeslot-overlap, relationship, or vacation rules; limits act as cost penalties). Consumes placement primitives, not the full validator.
- **Rule profile**: code-level `Record<ruleId, boolean>` restricting which validator rules a reduced consumer applies. Default profile for auto-fill; tenant-configurable persistence may follow later.
- **Auto-Frei (autom. Freizeitausgleich)**: the generated "Frei" entry on the next working day after a shift on an auto-off workplace. Owner: `src/utils/autoFrei.ts` — `isAutoFreiSource` (which pool shifts generate one), `getAutoFreiDate` (next working day; weekends and holidays yield none), `findAutoFreiToCleanup` (the generated entry to remove; never a manually booked Frei), `planAutoFreiPlacement` (cleanup vs. create vs. none). Callers own the side effects (mutations, dialogs, preview state).
- **Shift placement module (`schedule/placement/`)**: the single owner of a grid drop — the verdict, the write ordering, the cell lock and the confirmation. Interface: `place(request)` returning a `PlacementOutcome` (`applied` | `blocked` | `cancelled` | `noop`); the world (shifts, doctors, workplaces, settings, blocks, validator, cross-tenant lookup) is read-only and supplied per drop, so the request carries only intent (who, where, when, copy-or-move). Owns every write that ends in a `ShiftEntry`: grid create, grid move/copy, row-header batch, delete-to-Available. Claims every cell a request touches — source and target — so a second drop onto the same cell is refused rather than racing the first. Does **not** own rotation drops (springer hide, rotation-assignment drag-out, rotation-cell Joker/return) — those are rotation operations that arrive as drags and belong to the rotation owner.
- **Confirm port**: the one way the placement module asks "may I proceed?". `confirm(confirmation) → Promise<{ proceed, removeAbsence? }>` — a decision returned, not a callback invoked. Two adapters: `requestOverride` behind `useSchedulePlacement` in the app, a scripted yes/no/yes-and-remove in tests. Replaces the imperative `checkConflictsWithOverride`/`checkAbsenceDropConflicts` callbacks and the direct `requestOverride` form, which were the same question asked two ways. The port authorizes a pre-delete: only an entry the user agreed to remove is dropped from the plan, so declining never silently deletes.
- **Placement request / outcome**: the module's interface values. A request names concepts (`kind`, `source { kind, doctorId?, shiftId? }`, `target { date, position, timeslotId }`) and never mentions `DropResult`, `droppableId` prefixes or draggable-id encoding — the board translates those at the edge. An outcome reports what was written (`operations`, `warnings`), what blocked it, or what the confirm port answered.

## Tenant access (deepened 2026-09)

- **Tenant access (`tenantAccess`)**: the single owner of "which tenant is this request for, and may this user touch/see it?". Fail-closed: a corrupt `allowed_tenants` allow-list never widens access; `null`/`''`/`[]` model super-admin full access.
- **`resolveTenantAccess`**: the yes/no decision — may this user touch the tenant behind a token (drives the tenant middleware).
- **`listAccessibleTenantTokens`**: the listing decision — which tenants may this user *see*. Owns the fetch → parse → filter sequence over `db_tokens` and returns raw rows; each caller projects what it needs (the master route needs the token value to open a pool; the display routes strip it).

## DB proxy (deepening in progress 2026-09)

- **Entity registry (`repos/registry.ts`)**: the single owner of the `/api/db` write path. The router resolves `tableName` → descriptor and calls `dispatchEntityAction(ctx)`; column filtering, audit logging and realtime broadcast are owned here once, not repeated per dispatch branch. Adapters are HTTP-free (return results or throw `ProxyError`); the router only serialises.
- **Entity adapter**: an entity's HTTP-free operations (`list`/`get`/`create`/`update`/`delete`/`bulkCreate`) taking an `EntityContext`. The descriptor's adapter is merged over the **default adapter**, so a partial adapter (e.g. Doctor overrides only `create`/`update`) still inherits the rest — including the generic `bulkCreate` (stamp id/dates/created_by, filter the key union via `getValidColumns`, one atomic `bulkInsert`).
- **Entity descriptor**: per-entity config behind the seam — `guard` (deny hook), `afterCreate`, `onCreateDuplicate` (e.g. Workplace name-increment retry), and `audit` style (`enriched`/`plain`/`none`). A repo-ified entity whose behavior matches generic CRUD needs only a descriptor (e.g. `registerEntity('Qualification', { audit: 'plain' })`) — no custom adapter. All descriptors live in `repos/entityDescriptors.ts` (`registerAllEntityDescriptors()`), which imports NO route and NO `server/index.ts`, so they are unit-testable through `dispatchEntityAction` with a fake pool; the route is the only module that touches `server/index.ts`.
- **Write-permission guards**: the `can_edit_schedule` (ShiftEntry) and `can_approve_wishes` (WishRequest) checks run as descriptor `guard` fields, not an inline route block. `dispatchEntityAction` runs the guard for every action and each guard early-returns for reads, so `create`/`update`/`delete`/`bulkCreate` all flow through the same descriptor guard (bulkCreate moved behind the seam in PR 4). Denied writes throw `ProxyError(403, …, { missingPermission })`; the check is fail-closed against the master DB row (not the JWT).
- **`EntityContext`**: everything an adapter needs, resolved by the router (request-scoped pool, master pool `masterDb`, `isTenantDb`/`dbToken` for central-routing entities, cache key, realtime scope, actor, action, data/id/filters). Adapters never import a pool — the seam has two adapters: MySQL in prod, in-memory fakes in tests.
- **Central-routing entities (ShiftEntry)**: an entity whose writes route to the central store reads `masterDb`/`isTenantDb`/`dbToken` from the context and reports its own delete audit (`audit: 'none'`), because the central-vs-tenant delete distinction is beyond the descriptor's audit styles. Conflicts surface as `ProxyError(409, …, body)` so the central error handler serialises the payload.
- **`writeAuditLog` / `enrichAuditDetails` (`utils/auditLog.ts`)**: the shared audit path, extracted from the route so `admin.ts`, `atomic.ts` and the registry use one implementation without importing the route (which pulls in `server/index.ts` MySQL config at load time).

## Capability catalog (2026-10)

- **Capability**: one thing a user can accomplish in CuraFlow, named in domain terms and described independently of the endpoints that implement it — e.g. "assign a doctor to a workplace position on a date". A capability declares its params, preconditions, effects and tenant scope; the routes behind it are an attribute (`endpoints`), never the definition. One capability may span several routes and several modules; one route is rarely one capability.
  _Avoid_: function, endpoint, API operation, action
- **Capability catalog**: the published set of capabilities, generated from `server/catalog/capabilities.ts` into `catalog.json` + `catalog.schema.json`, with three projections (`catalog.flow.json`, `catalog.index.json`, `catalog.navigator.json`) and a `catalog.md` rendering. Served via `GET /api/catalog` and an MCP server. Its consumers are the flow-planning agent, the ticket-analysis agent and the in-app chatbot; see ADR-0002, ADR-0003 and ADR-0005.
  _Avoid_: API docs, API reference, endpoint list
- **UI anchor**: the page key from `src/pages.config.ts` (`Schedule`, `Staff`, `WishList`, …) that shows a capability, carried as `ui` and answered by the navigator projection to the question *where do I find this?*. A nullable value, because a capability without a page is a real gap. Not a URL and not a description: only a key that resolves against the registry is checkable, and a check that cannot fail is decoration (ADR-0005).
  _Avoid_: deep link, route, screen description
- **Guide entry**: the German click-path that reaches a capability, authored in `server/catalog/guide.ts` and joined into the navigator projection by capability id. Separate from the capability because it changes when the UI is reworded, not when the domain changes. Coverage is reported, not enforced: a capability without a verified path is an honest gap, not a defect (ADR-0006).
  _Avoid_: instructions, help text, documentation
- **Navigation assistant**: the in-app panel that answers *where do I find this function?* from the navigator projection. A model may choose **which** capability a question refers to, but the answer's label, page and steps always come from the catalog — never from the model. It cannot execute anything (ADR-0006).
  _Avoid_: chatbot (the vendor term), agent, copilot, voice control (that is the retired ElevenLabs feature)
- **Capability sequence**: an ordered list of capabilities, each bound to concrete arguments, that reaches a goal — what the flow planner produces from the catalog.
  _Avoid_: workflow plan, work-flow plan (Ticketsystem owns **Workflow** and means a department's current, pre-introduction way of working; see ADR-0003)
- **Current flow (Ist-Flow)**: a department's actual way of working today, before CuraFlow is introduced. Lives in Ticketsystem, derived from transcripts and sessions. **CuraFlow's catalog has no role in it.**
  _Avoid_: Workflow (that is Ticketsystem's term for the same thing — use it there, not here)
- **Target flow (Soll-Flow)**: the proposed future way of working, generated in Ticketsystem *from* the capability catalog with the current flow as context. Each current-flow step maps to a capability, to a `gap`, or to "stays manual".
  _Avoid_: Soll-Workflow, ideal flow
- **Capability predicate**: a structured clause in a capability's preconditions or effects, drawn from a small closed vocabulary (`requires`/`forbids`/`consumes`/`produces`/`sets`) and citing a rule id from `src/components/validation/rules/` where one applies, plus a one-line human gloss. Small and closed on purpose: it must be machine-checkable and human-legible at the same time.
  _Avoid_: rule, constraint (when you mean a catalog predicate)
- **Structural precondition**: a clause that decides whether a capability *applies* at all — `shift.delete` needs a shift to delete. Carries no severity and no rule id, and cannot be overridden.
  _Avoid_: requirement, constraint
- **Validation rule precondition**: a clause that a capability can violate while remaining meaningful — a missing qualification, a vacation overshoot. Cites a rule id from `src/components/validation/rules/` and carries that rule's severity (`blocker`/`warning`). Today these rules are enforced in the frontend only; the API accepts writes they would have flagged.
  _Avoid_: check, restriction
