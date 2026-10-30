# CuraFlow capability catalog (v1)

Generated from `server/catalog/capabilities.ts`. Do not edit.

## `staff.qualify` — Record that a doctor holds a qualification for a position.

- **Status:** draft
- **Module:** staff
- **Tenant scope:** tenant
- **Permission:** `can_manage_master_data`
- **Also called:** Qualifikation erteilen, Qualifikation zuweisen, Mitarbeiter qualifizieren
- **Params:** `doctor`, `position`
- **Endpoints:** `POST /api/db`

**Requires (structural):**
- Doctor does not hold the qualification already.

**Effects:** add qualified(doctor, position)

## `shift.assign` — Place a doctor into a position on a date.

- **Status:** verified
- **Module:** schedule
- **Tenant scope:** tenant
- **Permission:** `can_edit_schedule`
- **Also called:** Dienst eintragen, Mitarbeiter einteilen, Mitarbeiter auf Arbeitsplatz ziehen, Dienst zuweisen, Besetzung
- **Params:** `doctor`, `date`, `position`
- **Endpoints:** `POST /api/db`

**Rules that must pass:**
- Doctor holds the mandatory qualification for this position. — `qualification_requirements` (blocker)
- Doctor is not marked absent (Frei / Nicht verfügbar) that day. — `absence_conflict` (blocker)
- Doctor has no overlapping shift on the same timeslot. — `timeslot_overlap` (blocker)

**Also applies, not expressible as a predicate:** `consecutive_days`, `service_limits`, `staffing_minimums`, `vacation_overshoot`, `service_rotation_conflict`, `relationship_conflict`

**Effects:** add shift(doctor, date, position)

## `shift.move` — Move a doctor's existing shift from one date to another.

- **Status:** draft
- **Module:** schedule
- **Tenant scope:** tenant
- **Permission:** `can_edit_schedule`
- **Also called:** Dienst verschieben, Dienst umbuchen, Eintrag umtragen
- **Params:** `doctor`, `fromDate`, `toDate`
- **Endpoints:** `POST /api/db`

**Requires (structural):**
- Doctor holds a shift on the origin date.

**Rules that must pass:**
- Doctor is not marked absent on the destination date. — `absence_conflict` (blocker)
- Doctor has no overlapping shift on the destination date. — `timeslot_overlap` (blocker)

**Also applies, not expressible as a predicate:** `consecutive_days`, `service_limits`, `staffing_minimums`, `vacation_overshoot`, `service_rotation_conflict`, `relationship_conflict`

**Effects:** remove shift(doctor, fromDate); add shift(doctor, toDate)

## `shift.delete` — Remove a doctor's shift from a date.

- **Status:** draft
- **Module:** schedule
- **Tenant scope:** tenant
- **Permission:** `can_edit_schedule`
- **Also called:** Dienst löschen, Dienst entfernen, Eintrag austragen
- **Params:** `doctor`, `date`
- **Endpoints:** `POST /api/db`

**Requires (structural):**
- Doctor holds a shift on that date.

**Effects:** remove shift(doctor, date)

## `rotation.apply` — Apply a recurring rotation, placing the doctor into a position.

- **Status:** draft
- **Module:** rotation
- **Tenant scope:** cross-tenant
- **Permission:** `can_edit_schedule`
- **Also called:** Rotation anwenden, Rotation eintragen, Turnus übernehmen
- **Params:** `doctor`, `date`, `position`
- **Endpoints:** `POST /api/rotations`

**Rules that must pass:**
- Doctor holds the mandatory qualification for this position. — `qualification_requirements` (blocker)
- Doctor is not marked absent that day. — `absence_conflict` (blocker)

**Also applies, not expressible as a predicate:** `service_rotation_conflict`, `timeslot_overlap`, `consecutive_days`

**Effects:** add shift(doctor, date, position)

## `absence.create` — Record that a doctor is absent on a date.

- **Status:** draft
- **Module:** absence
- **Tenant scope:** tenant
- **Permission:** `can_approve_absence`
- **Also called:** Abwesenheit eintragen, Krankmeldung erfassen, Frei eintragen, Urlaub eintragen
- **Params:** `doctor`, `date`
- **Endpoints:** `POST /api/absence-requests`

**Requires (structural):**
- Doctor is not already marked absent that day.

**Effects:** add absent(doctor, date)

## `absence.cancel` — Clear a recorded absence for a doctor on a date.

- **Status:** draft
- **Module:** absence
- **Tenant scope:** tenant
- **Permission:** `can_approve_absence`
- **Also called:** Abwesenheit stornieren, Krankmeldung zurücknehmen, Frei austragen
- **Params:** `doctor`, `date`
- **Endpoints:** `DELETE /api/absence-requests/:id`

**Requires (structural):**
- Doctor is in fact absent that day.

**Effects:** remove absent(doctor, date)

## `wish.create` — Record a doctor's wish for a date.

- **Status:** draft
- **Module:** wish
- **Tenant scope:** tenant
- **Also called:** Wunsch eintragen, Wunsch erfassen, Wunschkiste befüllen
- **Params:** `doctor`, `date`
- **Endpoints:** `POST /api/db`

**Requires (structural):**
- No wish is recorded for that date yet.

**Effects:** add wish(doctor, date)

## `wish.approve` — Approve a doctor's wish for a date.

- **Status:** draft
- **Module:** wish
- **Tenant scope:** tenant
- **Permission:** `can_approve_wishes`
- **Also called:** Wunsch genehmigen, Wunsch bestätigen, Wunsch zusagen
- **Params:** `doctor`, `date`
- **Endpoints:** `POST /api/db`

**Requires (structural):**
- A wish is recorded for that date.
- The wish is not approved already.

**Effects:** add wishApproved(doctor, date)

## `wish.deny` — Discard a doctor's wish for a date.

- **Status:** draft
- **Module:** wish
- **Tenant scope:** tenant
- **Permission:** `can_approve_wishes`
- **Also called:** Wunsch ablehnen, Wunsch verwerfen, Wunsch absagen
- **Params:** `doctor`, `date`
- **Endpoints:** `POST /api/db`

**Requires (structural):**
- A wish is recorded for that date.

**Effects:** remove wish(doctor, date); remove wishApproved(doctor, date)
