# CuraFlow — Domain Glossary (CONTEXT.md)

Developer and AI-assistant glossary. These terms name the domain concepts and the seams of the codebase; use them in code, comments, and discussion. Started 2026-09-01 during the architecture review that deepened shift validation.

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

## Shift placement (deepened 2026-09)

- **Shift validation (`ShiftValidator`)**: the single owner of placement rules. A rule registry (9 rules, each producing `RuleViolation { ruleId, severity, message, shiftIds }`) evaluated by `validate()`.
- **Placement verdict**: the structured result of validation — `violations[]` plus optional `supervisorOverride` and `removableAbsence` facets. `blockers`/`warnings` string arrays are derived views, kept for the override dialog.
- **Supervisor override**: verdict facet naming the qualifying colleague present when training mode allows an unqualified placement.
- **Removable absence**: verdict facet naming the blocking "Nicht verfügbar" shift that the user may remove to proceed.
- **Placement primitives**: pure predicates (`isQualified`, `isExcluded`, training-mode second-occupancy evaluation) shared by validator rules, the auto-fill engine, the cost function, and cell renderers. One definition, no drift.
- **Placement settings**: pure parsers over tenant system settings (absence blocking rules, training mode, absence blocking positions) — the single source of parsed placement configuration.
- **Auto-fill**: deterministic suggestion engine. A deliberately reduced eligibility model (no timeslot-overlap, relationship, or vacation rules; limits act as cost penalties). Consumes placement primitives, not the full validator.
- **Rule profile**: code-level `Record<ruleId, boolean>` restricting which validator rules a reduced consumer applies. Default profile for auto-fill; tenant-configurable persistence may follow later.
- **Auto-Frei (autom. Freizeitausgleich)**: the generated "Frei" entry on the next working day after a shift on an auto-off workplace. Owner: `src/utils/autoFrei.ts` — `isAutoFreiSource` (which pool shifts generate one), `getAutoFreiDate` (next working day; weekends and holidays yield none), `findAutoFreiToCleanup` (the generated entry to remove; never a manually booked Frei), `planAutoFreiPlacement` (cleanup vs. create vs. none). Callers own the side effects (mutations, dialogs, preview state).

## Tenant access (deepened 2026-09)

- **Tenant access (`tenantAccess`)**: the single owner of "which tenant is this request for, and may this user touch/see it?". Fail-closed: a corrupt `allowed_tenants` allow-list never widens access; `null`/`''`/`[]` model super-admin full access.
- **`resolveTenantAccess`**: the yes/no decision — may this user touch the tenant behind a token (drives the tenant middleware).
- **`listAccessibleTenantTokens`**: the listing decision — which tenants may this user *see*. Owns the fetch → parse → filter sequence over `db_tokens` and returns raw rows; each caller projects what it needs (the master route needs the token value to open a pool; the display routes strip it).
