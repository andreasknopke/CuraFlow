# ADR-0003 — The catalog sits below the code, and serves three consumers through three projections

- **Status:** Accepted
- **Date:** 2026-10-30
- **Context:** `GLOSSARY.md` → Capability, Capability catalog, Capability predicate; ADR-0002; `src/components/validation/rules/`; `src/components/validation/placement/placementPrimitives.ts`; `prototype/capability-catalog/`

## Decision

ADR-0002 established *that* a capability catalog exists. This ADR settles *what it is allowed to claim* and *who reads it*.

### 1. The catalog sits below the code

The catalog is a **derived view of the code**, never an authority over it. Two consequences, both binding:

- **Everything the catalog asserts must be traceable to a source construct.** A precondition that cites a `ruleId` must cite a real `RuleId` from `src/components/validation/rules/`. A `status: verified` capability must point at the code that verifies it. Anything else is a hypothesis and must be labelled `draft`.
- **The catalog supplements the source, it does not replace it.** A consumer that can read the repo keeps reading the repo for files, symbols and line numbers. The catalog answers "does this capability exist and what does it demand", not "where is `decideHumanStep` defined". Any prompt rule that currently forces the consumer to verify against source (the `non_existent` list and the grep hard rules in Ticketsystem's `PLANNING_EXPLORE`) stays in force for symbols, and is only relaxed for capability-level questions.

### 2. Structural preconditions and validation rules are different things

The v1 prototype conflated them, and the difference decides whether the catalog is true:

- **Structural precondition** — the operation is meaningless without it. `shift.delete` requires a shift to delete. There is no severity, no warning, no override: the capability simply does not apply. Cites nothing.
- **Validation rule** — the operation is meaningful but violates a domain rule, and the rule carries a severity. Cites a `RuleId`.

The catalogue's `preconditions[]` therefore needs `kind: 'structural' | 'validation'`, and only the validation kind carries `severity` and `ruleId`.

### 3. Validation is frontend-only today, and the catalog must say so

`ShiftValidator` and its nine rules live under `src/`. The server stores `WorkplaceQualification` rows (`is_mandatory`, `is_excluded`) but **enforces nothing on write**: `POST /api/db/shifts` will accept a placement that the UI would have flagged.

This is not a defect to fix here, but it is a fact every consumer must be told, because it means "legal according to the catalog" and "accepted by the API" are currently different predicates. A capability that is only advisory in practice must carry that, or a flow plan will be validated against rules the runtime does not apply.

### 4. Three consumers, three projections, one source

The consumers do not want the same artifact:

| Consumer | Wants | Projection |
|---|---|---|
| Target-flow generator (Ticketsystem) | Which capabilities replace which manual steps? What stays manual? | **flow** — id, German label, aliases, module, `status`, plus the gaps |
| Ticket-analysis agent (Ticketsystem) | Does this exist? How would it integrate? | **index** — existence, aliases, module, endpoints, summaries |
| CuraFlow chatbot | "Where do I find this function?" | **navigator** — short answer plus a UI anchor |

All three are generated from `server/catalog/capabilities.ts`. None is hand-maintained. The rule from ADR-0002 stands: the source is authored, the artifacts are outputs.

**The catalog describes only what CuraFlow offers, so it feeds the *target* flow, never the *current* flow.** Atlas today renders the as-is process from transcripts, sessions and department knowledge — the catalog has no role there and must not be injected into it. The target flow is generated *from* the catalog, with the as-is flow as context: each as-is step is mapped to a capability id, to `status: gap` when CuraFlow has nothing for it, or to "stays manual" when it should not be automated. That mapping is a property of the generated flow, not of the capability.

This is exactly where two fields earn their place: `aliases` is the German matching vocabulary for as-is steps ("Programm: Excel, Rolle: Pflege"), and `status: gap` is the honest answer when nothing matches. A target flow built this way shows its holes instead of hiding them behind a fluent narrative.

### 5. MCP is the target interface, not the first step

The three projections are served through an MCP server rather than only a REST endpoint:

- **resource** `catalog://capability/<id>` — one capability per URI, so context cost is proportional to what the consumer asks for instead of dumping the whole catalog. This URI is also the join key that the generated target flow uses to reference a capability.
- **tool** `search_capabilities(query)` — resolves German ticket language against the catalog's English summaries via `aliases`.
- **tool** `capability_exists(alias)` — replaces inference from zero grep hits with an authoritative answer.
- **tool** `verify_plan(steps)` — the deterministic replay from the prototype. **This must not be behind an LLM.** "The LLM proposes, the checker decides" only holds if the checker is a function call.

`GET /api/catalog` from ADR-0002 is kept as the raw artifact; MCP is added as the interface where an agent is the consumer. The in-process chatbot calls `server/catalog` directly — an MCP hop inside the same Express process buys nothing.

**Ordering is part of the decision.** MCP is built *after* the schema is settled and the catalog is verified against the rule registry. A well-protocolised false catalog is worse than a hand-written Markdown one, because it looks authoritative.

### 6. Fields added to the capability shape

| Field | Why |
|---|---|
| `aliases: string[]` (German) | Tickets, ADRs, glossary and every prompt in Ticketsystem are German; `summary` is English. "Does this already exist?" fails on that gap, not on semantics. |
| `status: 'verified' \| 'draft' \| 'gap'` | Separates checked from inferred. `gap` lets the catalog state absence as a first-class answer instead of the consumer inferring it from nothing. |
| `severity` on validation preconditions | Without it, the live ticket about a *missing warning* would be classified as a *blocked action*. That is the wrong layer. |
| `module` | Needed for "where in the flow" and for coverage statistics. Derivable from the id, but the id is a naming convention, not a grouping contract. |
| `requiredPermission` | References a `PERMISSION_KEYS` value. Machine-checkable against `server/utils/permissions.ts`. |
| `verifiedAt: <commit-sha>` | The commit at which the capability was last checked against its sources. Lets a check demote a capability automatically when the code it describes has moved. |

## The fidelity gap this ADR has to close

The v1 catalog is not true about CuraFlow, and the evidence is specific.

**Invented rule ids.** The catalog cites `qualification.required`, `availability.absent`, `availability.occupied`, `shift.exists`, `absence.noShift`, `wish.exists`. The real rule registry contains `absence_conflict`, `consecutive_days`, `qualification_requirements`, `relationship_conflict`, `service_limits`, `service_rotation_conflict`, `staffing_minimums`, `timeslot_overlap`, `vacation_overshoot`. **Zero of the six cited ids exist.** ADR-0002 presented `ruleId` as the link to real code; it currently links to nothing. The drift test must validate every `ruleId` against the registry, or the field is decoration.

**One fact where the code has four categories.** `qualification_requirements` classifies workspace qualifications from two booleans:

| `is_mandatory` | `is_excluded` | Category | Severity |
|---|---|---|---|
| true | true | `discouraged` | warning |
| false | true | `excluded` | blocker, not overridable, evaluated first |
| true | false | `mandatory` | blocker |
| false | false | `preferred` | warning |

The catalog reduces all four to a single `qualified(doctor, position)` fact. "Preferred qualification missing" is invisible, and "excluded qualification present" — which outranks everything — cannot be expressed at all.

**A conditional rule with no representation.** Training mode (`qualification_training_mode`, default on) suspends the mandatory-qualification blocker entirely when another qualified colleague is assigned to the same workplace on the same day. The same capability is legal or illegal depending on a tenant setting and on other occupants. The catalog has no construct for this, and must not pretend otherwise: it is recorded as a known modelling gap, not silently dropped.

**Nine of ten rules are absent.** The prototype describes the shift-assignment surface with three invented preconditions. The real registry has nine rules covering absence conflicts, consecutive days, relationship conflicts, service limits, rotation conflicts, staffing minimums, timeslot overlap and vacation overshoot. v1 is not a condensed catalog; it is a sketch.

Consequence: **v1 capabilities are relabelled `status: draft`.** Nothing is `verified` until its preconditions are checked against the rule registry. The `catalog:check` gate from ADR-0002 gains a rule-id validation step, and `status: verified` requires that check to pass.

## Keeping it true

A catalog that is correct once and drifts is worse than no catalog, because it is believed. Five mechanisms, ordered by how much they actually carry.

### 1. Generate what can be generated

`src/components/validation/rules/index.ts` exports a real registry:

```ts
export const RULES: ValidationRule[] = [ new AbsenceConflictRule(), ... ];
```

Each rule has `abstract readonly id: string` and a `severity`. The catalog's rule table is therefore **imported, not transcribed**. This alone would have prevented the six invented rule ids: they are not inventable if the list comes from the registry. A renamed rule breaks the build instead of going stale, and a new rule appears without anyone remembering to add it — and then fails the coverage check in (3) because no capability claims it.

### 2. Runtime fidelity tests — the only real proof

`ShiftValidator` takes a `ShiftValidatorOptions` object, so it is constructible with fixture data. A test per capability:

1. build the minimal state that *should* violate a precondition,
2. run the real validator,
3. assert a `RuleViolation` with the expected `ruleId` **and** `severity`.

This tests the catalog against behaviour, not against documentation. Flip `QualificationRule` from `blocker` to `warning` and the test fails until the catalog follows. It is the only mechanism here that catches *semantic* drift.

Cost: one fixture per capability — roughly the effort of writing the test, which the project's testing rules require anyway.

### 3. Coverage gates in both directions

| Direction | Gate |
|---|---|
| rule in `RULES` with no capability citing it | baseline or CI red |
| `ruleId` in a capability that is not in `RULES` | CI red |
| route declared with no capability claiming it | baseline or CI red (ADR-0002) |
| `endpoints[]` entry that resolves to no route | CI red |
| `status: verified` | only if all of the above pass |

### 4. Expiry by commit, not by trust

`verifiedAt` records the commit a capability was checked against. A check compares that sha to the current tree: if anything under `src/components/validation/` or `server/routes/` changed since, `status` falls back to `draft`. Mechanical, cheap, and it catches exactly the case where the code moved and nobody followed.

### 5. Review attention

A PR touching `src/components/validation/rules/**` or `server/routes/**` without touching `server/catalog/**` requires the `catalog-reviewed` label. This enforces *looking*, not correctness — which is all a label can do.

### What none of this covers

- **A missing capability passes every gate.** All five check that what is present is correct. That an entire feature was never described is invisible to them; it needs a periodic inventory, which is a rhythm rather than a gate.
- **Only shift scheduling has a rule registry.** Auth, admin and master data have no equivalent, so those capabilities rest on hand-authoring plus route coverage — weaker.
- **Fidelity is not correctness.** If `QualificationRule` itself is wrong, the catalog describes it faithfully wrong. The tests prove agreement, not truth.

## Why not fix the breadth problem first

The other agent's feedback asked for 60–150 capabilities covering every module. This ADR rejects that ordering for the second time, now with a sharper reason: at 11 hand-written capabilities, six of them cite non-existent rule ids and one models four categories as one boolean. At 150, the error rate compounds and nothing detects it. Breadth without a source-of-truth check is a larger lie, not a fuller picture.

## Consequences

- **v1 stays schedule-core** and is explicitly `draft`. The next work is not more capabilities but *verification of the existing ones* against `src/components/validation/rules/`.
- **`catalog:check` gains three gates:** generated artifact matches committed artifact (ADR-0002), every `ruleId` resolves to a real rule, every `endpoints[]` entry resolves to a real route. "Keeping it true" above adds the reverse directions, the runtime fidelity tests and `verifiedAt` expiry.
- **The vocabulary collision must be fixed by us, not by the consumer.** Ticketsystem's glossary defines **Workflow** as a department's *current (pre-introduction) way of working*, and explicitly bans "Prozess/Ablauf" as synonyms. ADR-0002 says the catalog supports "work-flow plans", which is the same term for something unrelated. CuraFlow will say **capability sequence**, and `GLOSSARY.md` gains that term. Otherwise the ticket-analysis consumer will conflate "the bug is misplaced in the department's process" with "the capability is missing".
- **Swimlanes stay out of this repository.** A swimlane is an actor in a business process; the secretary who prints the document is a swimlane and is not a user in CuraFlow at all. Atlas already models lanes in BPMN (`<bpmn:lane>` plus a `Rolle:` line per task). The catalog's contribution to a lane is the capability id a task references, not a secondary role model.
- **Invariant checking remains an open gap.** The closed `add`/`remove` effect vocabulary cannot express exchange between entities (`swap` needed a custom op) and cannot enforce a post-condition (`wish.deny` leaves `wishApproved` orphaned; verified by execution). Both are recorded as evidence that the effect vocabulary is under-specified. Not fixed here: one known case does not justify an invariants mechanism, but two independent instances mean it is a pattern.
- **A consumer that can read code keeps reading code.** Relaxing Ticketsystem's grep hard rules is allowed for capability-level questions only, and only once `status: verified` is reachable.

## Open questions

1. **`gap` as a status or as its own entry kind?** Settled by section 4: it stays a `status` value, because the target-flow mapping needs to reference a capability slot that has no implementation. Empty `params`/`preconditions`/`effects` are the honest representation of that — the field should not invent structure it does not have. Revisit only if gaps outnumber capabilities.
2. **How to represent the training-mode conditional?** Options: an explicit `condition` clause, a separate capability variant, or documenting the rule as out of scope for static analysis. Deferred until the qualification model is verified.
3. **Does the target-flow generator need the `draft`/`verified` distinction, or only the ticket-analysis consumer?** The generator could be served by a projection that assumes current behaviour; the analyst needs provenance. Leaning: the generator needs it too, because proposing a `gap` as if it were a feature is the exact failure the field exists to prevent.
