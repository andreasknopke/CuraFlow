# Codebase map — "where does X live?"

Fast orientation for agents exploring CuraFlow. Read this **before** grepping:
it answers the first ten questions (which layer, which module, which symbol)
so you jump straight to a file instead of scanning `src/` and 5k-line pages.

- **Symbols, not line numbers.** Line numbers rot; symbols survive. Search for
  the symbol named here.
- **Vocabulary is canonical** — `CONTEXT.md` defines *Dienstplan*, *Wunsch*,
  *Verfügbarkeit*, *placement verdict*, *auto-Frei*, … Use those words.
- **Verified 2026-11-13** against the current tree. If a name here no longer
  resolves, fix this file in the same PR that renamed it.

## Orientation (read in this order)

1. `CONTEXT.md` — domain glossary; stops you inventing synonyms.
2. `AGENTS.md` — binding rules (TypeScript, security, tests, DB safety).
3. `docs/ARCHITECTURE.md` — system overview. Caveat: it predates the TS
   conversion and still shows `.js` server files; the server is TypeScript.
4. `docs/features/<topic>.md` — deep dive for the feature you touch.
5. `docs/adr/` — dated decisions, e.g. `0001-auto-frei-two-adapters.md`.
6. This file — wiring, symbols, traps.

## The two frontends and the API

| Entry | Built from | Audience |
|---|---|---|
| `index.html` | `src/main.tsx` → `src/App.tsx` | Department app (schedule, staff, wishes, vacation) |
| `master.html` | `src/master-main.tsx` → `src/master/MasterApp.tsx` | Master app (tenants, groups, central imports, DB admin) |

| Directory | Role | Not here |
|---|---|---|
| `src/` | Department React SPA (Vite, TanStack Query, Radix/shadcn) | no server logic, no SQL |
| `src/master/` | Master SPA with its own auth provider (`MasterAuthProvider`) | not the department UI |
| `server/` | Express API (TypeScript, ESM) | no React |
| `server/routes/` | HTTP handlers: validate → delegate | business rules that belong in utils/repos |
| `server/repos/` | entity registry + data access (`/api/db`) | HTTP concerns |
| `server/utils/` | domain services (tenancy, validation, migrations, push) | route handlers |
| `server/migrations/` | SQL history — applied manually, not by the app (see Traps) | the automatic schema runner |
| `e2e/` | Playwright specs, fixtures, global setup | unit tests |
| `docs/features/` | per-feature design notes | API truth |
| `help/` | German end-user CHM help project | app code |

## Feature: app shell, routing, auth (frontend)

- `src/App.tsx` — QueryClientProvider, Router, AuthProvider, route tree.
- `src/pages.config.ts` — `PAGES`, `pagesConfig` (`mainPage: 'Schedule'`); the
  route list is derived from this, not hand-written in `App.tsx`.
- `src/Layout.tsx` — navigation/chrome around every page.
- `src/components/AuthProvider.tsx` — `AuthProvider`, `useAuth`, `User`.
  `src/contexts/AuthContext.ts` is empty/dead (marked `@dead`, no consumers);
  ignore it.
- `src/api/client.ts` — `APIClient`, `api`, `EntityClient`, and the named
  `db` clients (`db.Doctor`, `db.ShiftEntry`, …). Also trusted-device tokens.
- `src/components/db/index.ts` — re-export of `api`/`db`; **not** a database.
- `src/components/PlanUpdateListener.tsx` — SSE listener; maps realtime
  entity events to TanStack query keys (`ENTITY_QUERY_KEYS`).
- `src/hooks/useIdleTimeout.ts`, `src/utils/autoLogout.ts` — session expiry.
- `src/pages/*.tsx` vary: some are thin wrappers (`Schedule.tsx` → board),
  others hold most of the feature (`Vacation.tsx`, `ServiceStaffing.tsx`).
  Check the page before assuming `src/components/` owns the logic.

### Theming (Hell / Dunkel / Tageshelligkeit)

| Concern | Where |
|---|---|
| Pure logic, storage format, DOM application | `src/theme/themeMode.ts` — `resolveThemeMode`, `normalizeBrightness`, `applyThemeToDocument` |
| React context | `src/components/ThemeModeProvider.tsx` — `useThemeMode` |
| Header control (sun/moon + dropdown) | `src/components/ThemeToggle.tsx` |
| Palette tokens | `src/index.css` — `--cf-*` in `:root` and `.dark` |
| Palette → utilities | `tailwind.config.js` — `colors.surface`, `colors.slate` |

- Neutral colours resolve through CSS variables; semantic colours (red,
  amber, emerald, the configured Dienstfarben) stay literal on purpose.
- Use `bg-surface` for backgrounds, **never** `bg-white` — `text-white` stays
  literal because it sits on coloured chips.
- Day brightness scales the light palette only; `.dark` uses absolute values.
- Colours from "Farben anpassen" (`ColorSetting`: sections, workplaces, roles)
  go onto the element as `--cf-tint-bg` / `--cf-tint-text` with `cf-tint` or
  `cf-tint-wash`, never as a resolved colour — that is what lets the dark theme
  keep the hue and drop the luminance. Helpers: `src/utils/colorTint.ts`
  (`tintProps`, `chipColorStyle`, `resolveChipPaint`).
- A chip must never keep an inline `backgroundColor` next to `cf-tint`: inline
  wins and pins the chip to the light theme. `resolveChipPaint` strips it.
- The chip time label inherits the chip foreground (`opacity-80`) — a fixed
  slate shade is wrong in one of the two themes.
- Semantic colours (red/amber/emerald/…) stay literal, but their pastel
  surfaces, dark text shades and pastel borders are re-tinted centrally for the
  dark theme — see the "Semantic colours in the dark theme" block at the end of
  `src/index.css`. It is *unlayered* on purpose so it beats Tailwind utilities;
  that is why it covers ~1000 call sites. Do not add `dark:bg-*-50` variants
  per spot — they lose to it anyway.
- Table pinned cells take their opaque background from `--table-pin-bg`. Never
  override it with a literal light colour (`[--table-pin-bg:#fff]`) — that is
  what left white header rows in the dark theme.
- Grid lines use `border-grid` (`--cf-grid-line`), not `border-slate-100`. Its
  value keeps a fixed 12-point drop below the surface so the grid stays visible
  at every day-brightness level. Neutral palette steps are fixed deltas
  (`- 2%`, `- 4%`, `- 9%`, `- 16%`) — never a fraction of `--cf-bg-brightness`,
  or the whole hierarchy compresses when the user dims the screen.
- Details: `docs/features/THEMING.md`.

### Backend auth and authorization

| Concern | Where | Key symbols |
|---|---|---|
| JWT middleware | `server/routes/auth.ts` | `authMiddleware`, `AuthRequest` |
| Login, 2FA, trusted devices, SSE | `server/routes/auth.ts` | `/api/auth/*`, `GET /events/stream` |
| Permission model | `server/utils/permissions.ts` | `PERMISSION_KEYS`, `PermissionKey`, `hasPermission`, `requirePermission`, `requireSuperAdmin`, `clampPermissionsToGranter`, `diffPermissionChanges` |
| Tenant access decision | `server/utils/tenantAccess.ts` | `resolveTenantAccess`, `listAccessibleTenantTokens` |
| 2FA / TOTP / trusted network | `server/utils/twoFactor.ts`, `totp.ts`, `twoFactorEmail.ts`, `trustedDevice.ts`, `trustedNetwork.ts` | — |
| Password policy | `server/utils/passwordPolicy.ts` | shared by client `src/utils/passwordPolicy.ts` |
| Audit | `server/utils/auditLog.ts`, `auditEvents.ts` | `writeAuditLog`, `logAuthEvent`, `logPermissionChange`, `logPlanChange` |

## Feature: schedule board (the largest subsystem)

`src/pages/Schedule.tsx` only renders `ScheduleBoard`. The board itself is
`src/components/schedule/ScheduleBoard.tsx` (~5.1k lines) — grep by symbol,
never read it whole.

| Piece | Where | Key symbols |
|---|---|---|
| Board shell, queries, view modes, export menu | `src/components/schedule/ScheduleBoard.tsx` | `ScheduleBoard`, `useQuery` keys `['shifts', from, to]`, `['doctors']`, `['systemSettings']` |
| Shared board context | `src/components/schedule/ScheduleBoardContext.ts` | `ScheduleBoardContextValue`, `ScheduleBoardContext` |
| Cell renderers | `src/components/schedule/useCellRenderers.tsx` | — |
| Chip marker (emoji) | `src/components/schedule/ShiftMarkerMenu.tsx` | `SHIFT_MARKER_OPTIONS`, `ShiftMarkerMenu`, `ShiftMarkerBadge`; stored on `ShiftEntry.marker`, reset in `decideMoveRequest`; wired in Wochenplan, Dienstbesetzung and Mitarbeiterplan |
| Chip hover text | `src/utils/shiftHoverTitle.ts` | `buildShiftHoverTitle` — Kürzel · Zeitfenster · Zeit; `includeFullName` for the Mitarbeiterplan |
| Chip order in a multi-staff cell | `src/utils/shiftStartOrder.ts` | `sortShiftsByStartTime` (Früh → Spät → Nacht, `order` tie-break), `sortShiftsByManualOrder`, `isManualCellOrder` (reads `order_manual`), `orderCellShifts` — use this for rendering; wired via `createScheduleShiftLookup(…, { startTimeOf })`; server twin `getShiftStartTime`/`compareShiftsByStartTime` in `server/utils/scheduleNameLabels.js` |
| Chip time label size/contrast | `src/components/schedule/DraggableShift.tsx` — `data-testid="shift-time-label"` |
| Cell context menu (right click) | `ScheduleBoard.tsx` (`handleCellContextMenu`) + `src/hooks/useClampedMenuPosition.ts` — the menu is clamped to the viewport. Offers block/unblock and info create/edit/delete; an existing info is rewritten via `updateInfoMutation` (`useScheduleMutations.ts`), never deleted and re-created. |
| Drag start/end, drop decoding | `src/components/schedule/useDragHandlers.ts` | `useDragHandlers`, injected `place(request)`; decodes `sidebar-doc-*`, `shift-*`, `available__*`, `rotation-assignment-*` |
| Drag primitives | `DraggableDoctor.tsx`, `DraggableShift.tsx`, `DroppableCell.tsx` | `@hello-pangea/dnd` ids |
| Mutations (optimistic + undo) | `src/components/schedule/useScheduleMutations.ts` | `useScheduleMutations`, auto-Frei mutations |
| View state / anchor | `src/hooks/useViewState.ts`, `src/utils/viewPreferences.ts`, `src/utils/scheduleAnchor.ts` | `useViewStateBridge`, `readScheduleAnchor`, `writeScheduleAnchor` |
| Sorting / filters | `doctorSorting.ts`, `DoctorSortMenu.tsx`, `rowQualFilter.ts` | `sortDoctorsForDisplay`, `buildRowQualSets`, `matchesRowQualFilter` |
| Sections / mobile | `sectionVisibility.ts`, `MobileScheduleView.tsx`, `useViewportBoundedHeight.ts` | `orderSections`, `isStickySectionAt`; mobile day view orders its blocks (`Dienste`, `Abwesenheiten`, `Sonstiges`, …) with `useSectionConfig().getSectionOrder()` + `orderSections`, same `section_config` as the board |
| Pool (Springer) shifts | `poolShiftQueries.ts`, `PoolShiftEditDialog.tsx`, `poolTimeslotOptions.ts` | `api.getVisiblePoolShifts` → `/api/groups/visible-shifts` |
| Timeslot picker | `TimeslotSelectionDialog.tsx`, `timeslotSelectionUtils.ts` | — |
| Auto-fill | `autoFillEngine.ts`, `costFunction.ts`, `serviceFairness.ts` | `generateSuggestions`, `CostFunction`, `WEIGHTS`, `computeServiceHistory` |
| Auto-Frei | `src/utils/autoFrei.ts`; server adapter `server/utils/sharedShiftTenantRules.ts` (`getSharedShiftAutoFreiDate`), `server/routes/groups.ts` (`ensureTenantAutoFreiEntry`) | `isAutoFreiSource`, `getAutoFreiDate`, `findAutoFreiToCleanup`, `planAutoFreiPlacement` |
| Export / print | `ExportPrintMenu.tsx`, `exportSettings.ts`, `planPdf.ts`, `linkedWorkplaceExport.ts` | `server/routes/schedule.ts` (`/export`, `/export-staff-plan`, `/notify`), `server/utils/staffPlanExport.ts` |

### The drop path (read this before touching drag & drop)

```
DroppableCell (@hello-pangea/dnd)
  → useDragHandlers.handleDragEnd
  → deps.place(request)                           // ScheduleBoard binds this to
                                                  // useSchedulePlacement().place
      → executePlacement(deps, request)           // placement/usePlacement.ts
          → decidePlacement(world, request)       // placement/decide.ts (pure)
              → world.validate(...)               // ShiftValidator
              → resolvePlacement(verdict, ctx)    // validation/placement/placementDecision.ts
              → planAutoFreiPlacement(...)        // utils/autoFrei.ts
          → confirm(confirmation)                 // ConfirmPort → OverrideConfirmDialog
          → writes.createMany / update / remove / reorder
              → useScheduleMutations.ts           // optimistic + undo + toasts
                  → planDb.schedule.ShiftEntry.*  // HTTP /api/plan-entries/schedule
                      → server/routes/planEntries.ts
                          → dispatchEntityAction (server/repos/registry.ts)
                              → ShiftEntry descriptor (server/repos/entityDescriptors.ts)
                                  → server/repos/shiftEntryRepo.ts
                                      → tenant DB + central absence store
```

| Step | Where | Key symbols |
|---|---|---|
| Decision (pure) | `src/components/schedule/placement/decide.ts` | `decidePlacement`, `placementCells`, `isWorkplaceActiveOnDate` |
| Runtime / writes | `src/components/schedule/placement/usePlacement.ts` | `usePlacement`, `executePlacement`, `applyOperations`, `PlacementWrites`, `ConfirmPort` |
| Board adapter | `src/components/schedule/placement/useSchedulePlacement.ts` | `useSchedulePlacement`, `place` |
| Interface values | `src/components/schedule/placement/types.ts` | `PlacementRequest`, `PlacementTarget`, `PlacementCell`, `PlacementWorld`, `PlacementPlan`, `ABSENCE_POSITIONS`, `NON_SERVICE_POSITIONS` |
| Confirmation UI | `src/components/validation/OverrideConfirmDialog.tsx` | — |

Semantics worth knowing:

- `decidePlacement` is pure: it returns the plan (operations + confirmation),
  never writes. The adapter performs the plan exactly once.
- The confirm port returns `{ proceed, removeAbsence? }`; declining must never
  pre-delete an entry. Rotation shifts are only removed after confirmation.
- The placement module owns **grid drops only**. Springer hide, rotation
  assignment drag-out, rotation-cell Joker/return are rotation operations and
  belong to the rotation owner (`server/routes/rotations.ts`).
- Every plan creates in bulk (`createMany`), even a single shift — one code
  path, one undo entry.

## Feature: plan release status

- `server/routes/planRelease.ts` — `/api/plan-release/*`: release periods,
  tenant minimum status, and post-release changes for plan cell markers.
- `server/routes/planEntries.ts` — `/api/plan-entries/:planType/*`: dedicated
  ShiftEntry reads/writes for `schedule` and `service_staffing`.
- `server/utils/planRelease.ts` — status/period types and
  `resolvePlanRelease` (day > week > month; missing records default to
  `released` for legacy data).
- `server/utils/planReleaseService.ts` — visibility filtering, plan
  classification, release persistence, and `recordReleasedPlanChanges`.
  Service entries must satisfy both release domains; audit records include
  doctor and position details for the shared UI.
- `src/api/client.ts` — `PlanEntryClient`, `planDb`, and release API methods.
- `src/components/schedule/PlanReleaseBar.tsx` — shared status icon button;
  status choices open only for `can_release_plans` admins.
- `src/components/schedule/PlanReleaseChanges.tsx` — range-scoped audit provider
  and cell-level change badge/details popover; used by the scheduler,
  service staffing, and staff plan (including empty cells after deletion).
- `src/components/admin/AdminSettings.tsx` — tenant-wide minimum release status.
- Generic `/api/db` ShiftEntry reads and `/api/schedule/export*` also enforce
  release visibility. Do not bypass the dedicated clients with `db.ShiftEntry`
  when changing a plan; otherwise post-release auditing is easy to miss.

## Feature: shift validation (the single rule owner)

| Piece | Where |
|---|---|
| Validator + verdict | `src/components/validation/ShiftValidation.tsx` — `ShiftValidator`, `createShiftValidator`, `ValidationResult`, `SupervisorOverride`, `RemovableAbsence` |
| Rule registry | `src/components/validation/rules/index.ts` — `RULES` (9 rules, execution order) |
| Rule contract | `src/components/validation/rules/ValidationRule.ts` — `ValidationRule`, `RuleViolation`, `RuleContext` |
| Individual rules | `absence_conflict`, `service_rotation_conflict`, `consecutive_days`, `service_limits`, `staffing_minimums`, `vacation_overshoot`, `qualification_requirements`, `timeslot_overlap`, `relationship_conflict` |
| Placement primitives | `src/components/validation/placement/placementPrimitives.ts` — `classifyWorkplaceQuals`, `holdsAnyQual`, `hasQualifiedColleague` |
| Parsed settings | `src/components/validation/placement/placementSettings.ts` — `parseAbsenceBlockingRules`, `parseTrainingMode`, `parseServiceLimits`, `parseStaffingMinimums` |
| Verdict → action | `src/components/validation/placement/placementDecision.ts` — `resolvePlacement` |
| Hooks | `src/components/validation/useShiftValidation.tsx`, `useOverrideValidation.tsx`, `useConflictScan.tsx` |
| Full-plan scan | `src/components/validation/scanForConflicts.ts` — `scanForConflicts` |

- Add a rule by extending `ValidationRule`, then append it to `RULES`. Both
  `validate()` and `scanForConflicts()` pick it up automatically.
- Demo/Konsil workplaces are **workplace-neutral** (`isWorkplaceNeutral()` in
  `src/utils/workplaceCategoryUtils.ts`): workplace-bound rules must skip them,
  or every Dienst + Demo day shows up as a blocker in the Regelprüfung.
- Auto-fill is a **deliberately reduced** eligibility model: it does not run
  `ShiftValidator`; service limits act as cost penalties. Do not "fix" it to
  call the validator without a product decision.
- `validate()` accepts an optional `ruleProfile` (`Record<ruleId, boolean>`),
  but no production caller passes one today.
- `TimeslotOverlapRule` emits a second ruleId, `timeslot_weekday`, for a
  specific weekday violation. The registry still contains 9 rule classes.

## Feature: wishlist (Wünsche)

- Page: `src/pages/WishList.tsx`; logic in `src/components/wishlist/`.
- Key files: `WishRequestDialog.tsx`, `WishMonthOverview.tsx`,
  `WishYearView.tsx`, `wishlistHours.ts`, `wishSubmission.ts`
  (`parseApprovalRules`, `getServiceWishStatus`), `wishCellResolution.ts`,
  `wishQualificationFilter.ts`, `wishPreferences.ts`, `WishReminderStatus.tsx`.
- Shared helpers: `src/utils/wishGrouping.ts`, `wishRange.ts`, `wishStatus.ts`.
- Offene Wünsche als Vorschlag in den Plänen: `src/components/schedule/wishSuggestions.ts`
  (`suggestionsForServiceCell`, `suggestionsForEmployeeDay`, `isSuggestionWish`,
  `cellHasRoom`, `describeSuggestion`) + `WishSuggestionChip.tsx`. Gilt für `noted`
  **und** `pending`, nur positive Dienstwünsche, und nur bei Platz in der Zelle
  (leer oder `workplaceAllowsMultiple`). Schalter: `showWishSuggestions` in den
  `view_preferences` der Seiten `schedule`, `serviceStaffing`, `staffPlan`.
  Ein Klick fragt zuerst (`wishSuggestionPrompt.ts` + `WishSuggestionDialog.tsx`
  + `useSuggestionPrompt.ts`: Ja / Nein verwirft / Abbrechen) und schreibt
  erst bei „Ja“ über `place({ kind: 'create', … })` bzw. `assignShift` — kein
  eigener Schreibpfad.
- Offene **Abwesenheitswünsche** als Vorschlag: `absenceSuggestions.ts`
  (`normalizeAbsenceSuggestions`, `suggestionsForAbsenceCell`,
  `suggestionsForEmployeeDay`, `absenceRequestByDoctorForDate`,
  `describeAbsenceRequestMarker`) + `useAbsenceSuggestions.ts` (Query-Key
  `['absence-requests', 'pending']`, geteilt mit dem Dashboard). Datenquelle ist
  die **Master-DB** (`/api/absence-requests`), nicht `WishRequest`. „Ja“ =
  `PATCH status=approved`, „Nein“ = `PATCH status=rejected` (nur
  `can_approve_absence`). Besonderheit Dienstbesetzung: **kein** Zellen-Chip,
  nur der Vermerk im Personen-Picker (`describeAbsenceRequestMarker`) — Einteilen
  darf den Antrag nicht entscheiden.
- Server: `WishRequest` entity descriptor → `server/repos/entityDescriptors.ts`;
  `server/utils/wishPlanSync.ts` (`resolveWishDecisions`,
  `syncWishesForPlannedShift`), `wishReminder.ts` (`checkAndSendWishReminders`),
  `centralWishes.ts` (cross-tenant central wishes).
- Cross-tenant wishes: `/api/groups/central-wishes` (`server/routes/groups.ts`).

## Feature: vacation and absences

- Pages: `src/pages/Vacation.tsx`; components in `src/components/vacation/`.
- `src/components/vacation/vacationBalance.ts` — `computeVacationBalance`,
  `decidePositionsForUrlaubsDays`, `parseAnnualVacationDays`,
  `hasTisowareConfirmation`.
- `src/components/vacation/absenceRequestUtils.ts`, `DoctorYearView.tsx`,
  `WeekdayRecurrenceDialog.tsx`, `VacationOverview.tsx`,
  `AbsenceRequestActionDialog.tsx` (shared Genehmigen/Ablehnen for a single
  pending request; used by the overview grid and the single-person year plan).
  A pending request stays decidable outside the contract window — only creating
  new absences is blocked there.
- Server routes: `server/routes/vacation.ts`, `absenceRequests.ts`,
  `absenceConflicts.ts`.
- Domain utils: `server/utils/centralAbsences.ts` (master-store sync,
  `writeShiftEntryToCentralAbsence`, `listShiftEntriesWithCentralAbsences`),
  `server/utils/absenceRequests.ts`, `absenceAssignmentConflicts.ts`,
  `rotationAbsenceGuard.ts`, `shiftVacationEntitlement.ts`,
  `vacationCentralAbsences.ts`.
- Absence positions are shared constants: see "Where the constants live".

## Feature: rotations (Springerpool / Rotationen)

- UI: `src/components/schedule/RotationAssignmentDialog.tsx`,
  `RotationDemandDialog.tsx`, `rotationTimeDisplay.ts`;
  admin: `src/components/admin/RotationGroupManagement.tsx`.
- Server: `server/routes/rotations.ts`; utils `rotationGroups.ts`,
  `rotationDemand.ts`, `rotationRelease.ts`, `rotationQualificationSync.ts`,
  `rotationAbsenceGuard.ts`.
- Cross-tenant visibility: `/api/rotations/visible-rotations`.
- Deep dive: `docs/features/SPRINGERPOOL_ROTATION_V2.md`.

## Feature: staff, qualifications, certificates, training

- Pages: `src/pages/Staff.tsx`, `Training.tsx`; components in
  `src/components/staff/` (`DoctorForm`, `DoctorQualificationEditor`,
  `CertificateManager`, `QualificationOverview`, `StaffingPlanTable`).
- Hooks: `src/hooks/useQualifications.ts`, `useCertificates.ts`.
- Training: `src/components/training/*` (`trainingContractUtils.ts`,
  `TrainingMultiYearOverview.tsx`, `TransferToSchedulerDialog.tsx`).
- Server: `server/routes/staff.ts`, `certificates.ts`; utils
  `qualificationEvidence.ts`, `certificateAnalyzer.ts`.
- **Mirror mode (Spiegelmodus)**: mirrors the Weiterbildungs-Rotationsplaner
  workplaces into the scheduler as materialized `ShiftEntry` rows
  (`rotation_mirror = 1`). Pure planner `planRotationMirrorRows` in
  `server/utils/rotationMirrorPlan.ts` (`mirrorKey`, `doctorDateKey`,
  `cellDateKey`, `workplaceAllowsMultiple`); sync engine
  `server/utils/rotationMirror.ts` (`syncTrainingRotationMirror` reconcile,
  `createMirrorOverride`, `isMirrorEnabled`, `syncMirrorAfterShiftWrites`,
  `syncMirrorAfterRotationWrite`, `syncMirrorAfterSettingWrite`); availability
  port `server/utils/staffingAvailability.ts` (`isDoctorAvailable`, UTC days);
  endpoint `POST /api/rotation-mirror/sync` (`server/routes/rotationMirror.ts`);
  triggers `replaceTrainingRotationRange` (`server/routes/atomic.ts`), admin
  position rename (`server/routes/admin.ts`), and the registry
  (`server/repos/registry.ts`: `notifyMirrorAfterShiftWrites`,
  `notifyMirrorAfterRotationWrites`, `notifyMirrorAfterSettingWrite`); sentinel
  skip in `server/repos/shiftEntryRepo.ts`; migration `040_add_rotation_mirror.sql`
  (`ShiftEntry.rotation_mirror`, `TrainingRotationMirrorOverride`). Admin
  toggle `training_rotation_mirror` in `src/components/admin/AdminSettings.tsx`.
  See ADR-0007.
- Deep dive: `docs/features/TRAINING.md`.

## Feature: service staffing and staffing plan

- Pages: `src/pages/ServiceStaffing.tsx`, `StaffPlan.tsx`.
- Shared logic: `src/components/schedule/staffingUtils.ts`,
  `staffingWishRanking.ts`, `serviceFairness.ts`, `staffPlanServiceOptions.ts`;
  `src/utils/serviceStaffing*.ts`, `staffPlanChipLabel.ts`,
  `staffingUtils.ts`, `shiftTimeDeviation.ts`.
- Server: `server/utils/staffPlanExport.ts`,
  `server/utils/scheduleExportSections.js`;
  `/api/schedule/export-staff-plan`.
- `StaffPlan.tsx` cell picker: `serviceWorkplaces` drives the picker, the legend
  and the export columns. `rotationWorkplaces` is a separate, usually empty list
  gated by the header switch (`showRotations`, persisted in
  `view_preferences.staffPlan`) — rotations are selectable only when it is on,
  but always visible as chips once they exist.
- Timeslot label resolution lives in `src/utils/scheduleTimeDisplay.ts`. The
  auto-created window is named `F1` (`DEFAULT_TIMESLOT_LABEL` in
  `server/utils/ensureDefaultWorkplaceTimeslots.ts`, shared by both seeders and
  the rename migration) because its name shows up as a label in narrow columns.
  The Mitarbeiterplan legend explains the window names with their hours.
- Planner notes (`StaffPlanCellNote`, keyed by employee + day) live in
  `src/components/schedule/useCellNotes.ts` — one hook, shared by Wochenplan,
  Dienstbesetzung and Mitarbeiterplan. `StaffPlanNoteDialog.tsx` edits them.
  Entry points: `ShiftPicker.onEditNote` (empty cell in the Mitarbeiterplan) and
  `ShiftMarkerMenu.onEditNote` under the emoji grid, i.e. the chip right-click in
  all three views. The text is hover-only (`DraggableShift.noteText`,
  `hoverTitle` in the Mitarbeiterplan) and never becomes a chip.
- Auto-Frei on the next day is planned by `src/utils/autoFrei.ts`
  (`planAutoFreiPlacement`). The "belegter Folgetag" question is asked **once**
  for every view, because all three write the same `ShiftEntry` rows:
  `src/components/schedule/autoFreiReplace.ts` owns the wording, the tenant
  switch `SystemSetting.auto_frei_auto_replace`, the sessionStorage opt-in,
  `findAutoFreiReplaceRequest` (does this placement raise the question?) and
  `decideAutoFreiReplace` (proceed / replace). `useAutoFreiReplace.ts` owns the
  pending prompt and the dialog props, so a view only calls `decide(conflict)`
  before its first write and renders `<AutoFreiReplaceDialog {...dialogProps} />`.
  Consumers: `ServiceStaffing.tsx`, `useShiftAssignment.ts` (Mitarbeiterplan) and
  `useSchedulePlacement.ts` (Wochenplan drop, where `Nein` becomes
  `skipOperationIds` so the next-day update is dropped instead of the whole plan).
- Plan undo: `src/hooks/useShiftUndoJournal.ts` groups every write of one user
  action (assignment, auto-Frei, released rotation, removed absence), keeps the
  last three groups and patches the cached shift list. Its
  `run(action)` wrapper is what makes one user action one group, so views must
  not call `begin`/`commit` by hand. Triggered by `ShiftUndoButton.tsx` and
  `useUndoShortcut.ts` (Ctrl+Z) — shared, not re-implemented per view.
  Known asymmetry: the Wochenplan still keeps its own inverse-operation stack
  inside `useScheduleMutations.ts` (fed by `setUndoStack`), because its write
  paths (auto-fill, clear week, context menus) are not funnelled through one
  choke point. Undo semantics must stay identical; if you change one recorder,
  change the other, or migrate the board to `undoJournal.run` around each of
  those paths.
- Deep dive: `docs/features/STAFF_PLAN.md`.

## Feature: statistics

- Page: `src/pages/Statistics.tsx`; components in `src/components/statistics/`
  (`WorkingTimeReport`, `ComplianceReport`, `AbsenceReport`,
  `WishFulfillmentReport`) plus pure `*Utils.ts` and `exportUtils.ts`.
- Deep dive: `docs/features/STATISTICS.md`.

## Feature: admin, settings, tenant and master management

- Department admin: `src/pages/Admin.tsx`, `src/components/admin/*`
  (`UserManagement`, `UserPermissionsDialog`, `DatabaseManagement`,
  `SystemLogs`, `TenantGroupManagement`, `RotationGroupManagement`,
  `ServerTokenManager`, `WorkplaceLinkManagement`).
- Settings dialogs: `src/components/settings/*` (`WorkplaceConfigDialog`,
  `QualificationManagement`, `TeamRoleSettings`, `ShiftTimeRuleManager`,
  `ColorSettingsDialog`, `SectionConfigDialog`, `AppSettingsDialog`).
- Arbeitszeit-Anteil (`Workplace.work_time_percentage`): rendered/edited in
  `WorkplaceConfigDialog` and `TenantGroupManagement` (shared workplaces).
  `flat_rate` (Pauschale) / `individual_billing` (individuelle Abrechnung)
  force the effective share to 0 % — always read it via
  `effectiveWorkTimeFactor` in `src/utils/workTimeBilling.ts` (server twin:
  `server/utils/workTimeBilling.ts`), never from the raw column.
- Stunden zählen (drei Stellen, müssen übereinstimmen): `buildShiftInterval`
  (`scheduleBoardHelpers.tsx`, Wochenplan-Zeitkonto), `shiftToInterval`
  (`WorkingTimeReport.tsx`) und `shiftToInterval` (`server/routes/master.ts`).
  Alle gewichten die Dauer mit `effectiveWorkTimeFactor`. Es gibt **keinen**
  `service_type === 2`-Sonderfall mehr; Rufbereitschaft zählt anteilig.
- Master app: `src/master/pages/*`, `MasterApp.tsx`, `MasterLayout.tsx`,
  `MasterAuthProvider.tsx`.
- Server routes: `server/routes/admin.ts` (migrations, logs, tokens),
  `server/routes/groups.ts` (cross-tenant groups, pool shifts, central
  absences/wishes), `server/routes/master.ts` (~5.5k lines: tenants, central
  employees, imports), `server/routes/masterDbDump.ts`,
  `server/routes/tisoware.ts`, `server/routes/workplaceLinks.ts`.
- Nightly crons (started from `server/index.ts` after startup migrations):
  `server/utils/tisowareCron.ts` (01:30, absences) and
  `server/utils/stammdatCron.ts` (02:00, Stammdaten-Import — auto-migrates
  `EXACT_MATCH` updates and `NO_MATCH` creates via
  `server/utils/masterImport.ts`; `AMBIGUOUS` entries stay manual in
  `src/master/pages/MasterStammdatImport.tsx`; disable with
  `STAMMDAT_AUTO_IMPORT=false`).
- Tenant import policy: `server/utils/tisowareImportSettings.ts`
  (`tisoware_import_mode` in the tenant `SystemSetting`, `daily`|`never`,
  default `daily`). `startTisowareCron(db, { getTenantDb })` reads it per
  active tenant and skips employees linked only to paused departments; the
  on-demand `refreshTenantTisowareAbsences` skips them too
  (`reason: 'import_disabled'`). Admin UI: `AdminSettings.tsx`,
  `data-testid="admin-settings-tisoware-import-mode"`.
- Manual Tisoware import: `src/components/vacation/TisowareImportDialog.tsx`
  (button in the Abwesenheiten header) → `POST /api/vacation/tisoware-refresh`
  with `doctorIds` + `dateFrom`/`dateTo`; period presets are sent as explicit
  ISO dates, "all employees" is sent without `doctorIds`. Period filtering is
  an overlap test in `fetchTisowareAbsences` (`server/utils/tisowareImport.ts`).
- Tenant groups deep dive: `docs/features/TENANT_GROUPS.md`.

## Feature: multi-tenancy

- Every request: JWT (`Authorization`) + optional tenant DB token
  (`X-DB-Token`). `tenantDbMiddleware` decrypts the DB token and attaches
  `req.db` (tenant pool) — `server/index.ts`.
- Pool cache/ownership: `getTenantDb`, `tenantPools`, `removeTenantPool`
  (`server/index.ts`). Crypto: `server/utils/crypto.ts`.
- Access decision: `server/utils/tenantAccess.ts` — fail-closed; a corrupt
  `allowed_tenants` list never widens access.
- Cross-tenant data lives in the **master DB** via central stores and group
  utilities: `centralAbsences.ts`, `centralWishes.ts`, `tenantGroups.ts`,
  `rotationGroups.ts`, plus the master employee/import helpers
  (`server/utils/master*.ts`).
- Read paths: `/api/groups/visible-shifts`, `/api/groups/central-absences`,
  `/api/groups/central-wishes`, `/api/rotations/visible-rotations`,
  `/api/workplace-links/visible-links`.
- Rule: tenant queries use `req.db`, never a module-level pool. Master data
  goes through the master pool passed explicitly.

## Feature: realtime updates (SSE)

- Server: `server/utils/realtime.ts` — `buildRealtimeScope`,
  `registerRealtimeClient`, `broadcastPlanUpdate`, `broadcastUserEvent`,
  `isPlanSyncEntity`. Endpoint: `GET /api/auth/events/stream`.
- Generic `/api/db` writes broadcast from `dispatchEntityAction`
  (`server/repos/registry.ts`), not from `dbProxy.ts` directly.
- Batch plan writes: `server/routes/atomic.ts`.
- Other broadcasters: `server/routes/rotations.ts`, `server/routes/master.ts`,
  `server/utils/rotationGroups.ts`, `server/utils/rotationQualificationSync.ts`,
  `server/utils/masterEmployeeWorkSettings.ts`.
- Client: `src/components/PlanUpdateListener.tsx` maps entity → query keys
  (`ENTITY_QUERY_KEYS`). A new entity without an entry invalidates only the
  default `['shifts']` keys.
- Own-write echo: `/api/db` writes carry `x-realtime-client-id`
  (`src/lib/realtimeClientId.ts`), the router puts it into `EntityContext`
  (`originClientId`), and `broadcastPlanUpdate` echoes it. The listener skips
  `['shifts']` for the writer's own event — `useShiftAssignment` patched that
  cache already, and a refetch would reload up to 5,000 rows per cell edit.
- Server gate: `server/utils/realtime.ts` — `PLAN_SYNC_ENTITIES` (read via
  `isPlanSyncEntity`). An entity missing from that set is never broadcast.

## Feature: `/api/db` — the generic entity API

| Step | Where | Key symbols |
|---|---|---|
| Client | `src/api/client.ts` | `EntityClient.list/filter/get/create/update/delete/bulkCreate/bulkDelete`, `db.<Entity>` |
| Route | `server/routes/dbProxy.ts` | `POST /api/db` body `{ action \| operation, entity, data, id, ids, query, sort, limit, skip }` |
| Dispatch | `server/repos/registry.ts` | `registerEntity`, `getEntityDescriptor`, `dispatchEntityAction`, `defaultAdapter`, `ProxyError`, `EntityAction` |
| Entity behavior | `server/repos/entityDescriptors.ts` | `registerEntity(...)` for `Workplace`, `Qualification`, `WishRequest`, `Doctor`, `ShiftEntry` |
| ShiftEntry writes | `server/repos/shiftEntryRepo.ts` | `createShiftEntry`, `updateShiftEntry`, `deleteShiftEntry`, `bulkCreateShiftEntry`, `SHIFT_ENTRY_TABLE` |
| ShiftEntry guard | `server/repos/entityDescriptors.ts` | `guardShiftEntry`, `resolveShiftEntryPositionsForGuard` |
| Base-table DDL / lazy ensure | `server/scripts/seed-runtime-shared.js`, `server/routes/dbProxy.ts` | `ensureTenantBaseTables`, `TENANT_BASE_TABLES`, `TENANT_BASE_TABLE_SET`, `ensureTenantBaseSchema` |
| Write permission guard | `server/utils/dbAccessGuard.ts` | `dbProxyDenialReason`, `isAccountLevelTable` |

Adding a new entity to `/api/db`:

1. Table + columns. Base tables need `CREATE TABLE IF NOT EXISTS` in
   `server/scripts/seed-runtime-shared.js` (`ensureTenantBaseTables`) and an
   entry in `TENANT_BASE_TABLES` (`server/routes/dbProxy.ts`). Also add the
   numbered SQL file and the inline DDL — see Traps.
2. `registerEntity('<Table>', { … })` in `entityDescriptors.ts` if behavior
   differs from the default adapter.
3. Client handle in `db` (`src/api/client.ts`) and its type in
   `src/types/models.ts`.
4. Realtime: add the entity to `PLAN_SYNC_ENTITIES`
   (`server/utils/realtime.ts`) and to `ENTITY_QUERY_KEYS`
   (`src/components/PlanUpdateListener.tsx`).
5. Server test in `server/__tests__/` (registry + route).

## Feature: compound plan writes (`/api/atomic`)

- `server/routes/atomic.ts` — one endpoint (`POST /api/atomic`) taking a named
  `operation`: `checkAndUpdate` (optimistic lock on `updated_date`),
  `checkAndCreate`, `upsertStaffing`, `replaceTrainingRotationRange`. Each
  runs in a single transaction, with one broadcast/audit.
- Use it for check-then-write operations that must not race. Plain CRUD goes
  through `/api/db`; bulk entity writes can use `/api/db` `bulkCreate` /
  `bulkDelete`.
- `docs/features/INDEX.md` treats this route as the audit choke point for new
  plan-writing features.

## Where the constants and settings live (never hardcode)

| Tunable | Location |
|---|---|
| Placement settings (absence blocking, training mode, service limits, staffing minimums) | `src/components/validation/placement/placementSettings.ts`, parsed from `SystemSetting` rows |
| Auto-fill cost weights | `src/components/schedule/costFunction.ts` — `WEIGHTS`, `CostFunction` |
| Role defaults | `src/components/validation/ShiftValidation.tsx` — `DEFAULT_SPECIALIST_ROLES`, `DEFAULT_ASSISTANT_ROLES` |
| Absence / non-service positions | `src/components/schedule/placement/types.ts` — `ABSENCE_POSITIONS`, `NON_SERVICE_POSITIONS`; `placementSettings.ts` — `ABSENCE_BLOCKING_POSITIONS`; `server/utils/centralAbsences.ts` — `CENTRAL_ABSENCE_POSITIONS` |
| Active working days fallback | `src/components/schedule/placement/decide.ts` — `DEFAULT_ACTIVE_DAYS` |
| Colors | `src/utils/colorDefaults.ts` — `DEFAULT_COLORS` |
| Permissions | `server/utils/permissions.ts` — `PERMISSION_KEYS` (admins), `USER_PERMISSION_KEYS` (regular accounts) |
| Export defaults | `src/components/schedule/exportSettings.ts` |
| Migration numbers | `server/migrations/` (current max `039`) |

## Traps (things agents get wrong here)

1. **`server/migrations/*.sql` is not applied automatically.** The runtime
   schema is ensured by idempotent inline DDL in `server/utils/tenantMigrations.ts`
   (`runTenantMigrations`), `server/utils/masterMigrations.ts`
   (`runMasterMigrations`), `server/utils/schema.ts` (`ensureColumns`,
   called at startup from `server/index.ts`), and the central-store
   `ensure*Tables` helpers. `AGENTS.md` still requires a numbered SQL file
   for every schema change (`docs/SETUP.md` applies them manually) — write
   **both**, or you ship a file the app never runs.
2. **Two ShiftEntry write paths.** Normal CRUD → `/api/db` (descriptor +
   `shiftEntryRepo.ts`). Check-then-write operations → `/api/atomic`
   (transaction + optimistic lock). `/api/schedule` only exports and notifies.
3. **ShiftEntry special behavior lives in the descriptor/repo**, not in the
   route: central-absence routing, sentinels, auto-time, bulk create. Don't
   re-implement it in a new route.
4. **`ShiftValidator` is the only placement rule owner.** Auto-fill is a
   reduced model; `ruleProfile` exists but is unused in production.
5. **Placement ≠ rotations.** The placement module owns grid drops only;
   springer hide / rotation assignment / Joker / return are rotation ops.
6. **`db` is not a database.** It is an HTTP `EntityClient`; `src/components/db/index.ts`
   only re-exports it.
7. **`base44` is deprecated.** It is a compatibility shim in
   `src/api/client.ts`; do not add callers.
8. **Tenant queries need `req.db`.** A module-level pool silently reads the
   master DB or the wrong tenant. Cross-tenant reads go through central
   stores/groups routes.
9. **Realtime is gated twice.** A new entity needs `PLAN_SYNC_ENTITIES`
   (`server/utils/realtime.ts`, server gate) **and** `ENTITY_QUERY_KEYS`
   (`PlanUpdateListener.tsx`, client invalidation); otherwise the write is
   silent and the UI keeps stale data.
10. **Auto-Frei is narrow.** Generated only for shifts on `auto_off`
    workplaces (services, and rotation workplaces configured with it), on the
    next working day; weekends and holidays yield none. Cleanup must never
    remove a manually booked "Frei" (`findAutoFreiToCleanup`).
11. **Legacy `.js` in `server/`** (`scheduleExportSections.js`,
    `scheduleNameLabels.js`, `runMigration.js`, `migrateUsers.js`) is
    pre-existing. Do not add new ones.
12. **`docs/features/INDEX.md` migration reservations are stale** — it lists
    032 as the max and reserves 033+, but `033_add_view_preferences.sql`
    already exists. Take the next free number from the directory.
13. **Page file size is misleading in both directions.** `src/pages/Schedule.tsx`
    is 6 lines (feature is `src/components/schedule/`), while
    `src/pages/Vacation.tsx` and `ServiceStaffing.tsx` are >1.5k lines each.
    Check the page before deciding where the logic lives.

## Exploring efficiently

1. **Use this file for "where", `rg` for "which line".** Text sweeps beat
   symbol servers for UI strings and German labels.
2. **Scope searches** to `src` or `server` and skip tests:
   `rg -n "symbol" src --glob '!**/__tests__/**'`.
3. **Outline big files first.** `rg -n "^export" <file>` or grep a known
   symbol, then read the surrounding slice. `ScheduleBoard.tsx` (~5.1k) and
   `server/routes/master.ts` (~5.5k) are the main offenders.
4. **Follow the write path** from the UI: `db.<Entity>.<action>` →
   `entityDescriptors.ts` → `shiftEntryRepo.ts` (or the descriptor's adapter).
5. **Follow the read path** from a query key: `rg -n "queryKey:"` then the
   matching `invalidateQueries`.
6. **Fan out independent areas** (frontend / backend / migrations / tests) to
   parallel explore subagents with this file as the shared brief.
7. **Exclude** `node_modules/`, `dist/`, `coverage/`, `README.pdf`.
8. **Deep dives** are already written: `docs/features/<TOPIC>.md` mirrors the
   feature names above (SCHEDULE, WISHLIST, VACATION, TRAINING, STATISTICS,
   STAFF_PLAN, TENANT_GROUPS, SPRINGERPOOL_ROTATION_V2, …).

## Keeping this fresh

- Update this file in the **same PR** that renames a symbol or moves a module.
- Prefer naming a symbol over a line; if a path stops resolving, fix it here.
- If you add a feature module, add one row to the right table — not a new
  section unless the feature spans layers.
