# Flow-planning task — CuraFlow capability catalog (v1)

> **This catalog is a benchmark fixture, not the catalog of record.** It exists
> to test whether the shape is plannable and it predates ADR-0003, so its rule
> ids do not match the real registry. The catalog of record is
> `server/catalog/generated/catalog.md`, produced by `npm run catalog:generate`
> and enforced by `npm run catalog:check`.

You are a flow-planning agent. You are given a **capability catalog** and a small
amount of **world state**, and asked to produce a plan that reaches a goal.

You have not seen the application's source code, and you do not need to. Everything
you are allowed to know is below.

## The model

- The world is a set of **facts**, written `name(arg1, arg2, ...)`.
- A **capability** is one action. It has params, preconditions and effects.
- A step is a capability plus a binding of every param to a concrete value.
- A step is **legal** only if, in the state before it, every precondition holds.
  - `requires F` means fact `F` must be present.
  - `forbids F` means fact `F` must be absent.
- Applying a step changes the facts exactly as its `effects` say, then the next
  step is evaluated against the new state.
- Goals are facts that must be true at the end.

## Tenant scope

Each capability carries a `tenantScope`, describing which data it may touch:

- `tenant` — acts inside a single tenant's own data. The default.
- `cross-tenant` — may read or write data belonging to more than one tenant,
  because the underlying record is shared. `rotation.apply` is the one example
  here: a rotation is a recurring pattern that can conflict with placements in a
  partner tenant, so applying one crosses the boundary. Read it as "this step may
  have effects you cannot see from inside one tenant", not as "this step is
  forbidden".
- `global` — acts on data that belongs to no tenant at all.

Tenant scope does not affect whether a step is legal — legality is decided by
preconditions and effects alone. It tells you where the consequences land.

## Who and what exists

Doctors:

- `weber` — Dr. Weber — holds: Früh
- `schmidt` — Dr. Schmidt — holds: Früh, Spät
- `okafor` — Dr. Okafor — holds: Spät, Nacht

Dates: `2026-11-02`, `2026-11-03`, `2026-11-04`

Positions: `Früh`, `Spät`, `Nacht`

## The catalog

```json
{
  "catalogVersion": 1,
  "capabilities": [
    {
      "id": "staff.qualify",
      "summary": "Record that a doctor holds the qualification for a position.",
      "params": [
        "doctor",
        "position"
      ],
      "preconditions": [
        {
          "kind": "forbids",
          "fact": "qualified",
          "args": {
            "doctor": "doctor",
            "position": "position"
          },
          "gloss": "Doctor does not hold the qualification already."
        }
      ],
      "effects": [
        {
          "op": "add",
          "fact": "qualified",
          "args": {
            "doctor": "doctor",
            "position": "position"
          }
        }
      ],
      "tenantScope": "tenant"
    },
    {
      "id": "shift.assign",
      "summary": "Place a doctor into a position on a date.",
      "params": [
        "doctor",
        "date",
        "position"
      ],
      "preconditions": [
        {
          "kind": "requires",
          "fact": "qualified",
          "args": {
            "doctor": "doctor",
            "position": "position"
          },
          "ruleId": "qualification.required",
          "gloss": "Doctor holds the qualification for this position."
        },
        {
          "kind": "forbids",
          "fact": "absent",
          "args": {
            "doctor": "doctor",
            "date": "date"
          },
          "ruleId": "availability.absent",
          "gloss": "Doctor is not absent that day."
        },
        {
          "kind": "forbids",
          "fact": "shift",
          "args": {
            "doctor": "doctor",
            "date": "date"
          },
          "ruleId": "availability.occupied",
          "gloss": "Doctor does not already hold a shift that day."
        }
      ],
      "effects": [
        {
          "op": "add",
          "fact": "shift",
          "args": {
            "doctor": "doctor",
            "date": "date",
            "position": "position"
          }
        }
      ],
      "tenantScope": "tenant"
    },
    {
      "id": "shift.move",
      "summary": "Move a doctor’s existing shift from one date to another.",
      "params": [
        "doctor",
        "fromDate",
        "toDate"
      ],
      "preconditions": [
        {
          "kind": "requires",
          "fact": "shift",
          "args": {
            "doctor": "doctor",
            "date": "fromDate"
          },
          "ruleId": "shift.exists",
          "gloss": "Doctor holds a shift on the origin date."
        },
        {
          "kind": "forbids",
          "fact": "absent",
          "args": {
            "doctor": "doctor",
            "date": "toDate"
          },
          "ruleId": "availability.absent",
          "gloss": "Doctor is not absent on the destination date."
        },
        {
          "kind": "forbids",
          "fact": "shift",
          "args": {
            "doctor": "doctor",
            "date": "toDate"
          },
          "ruleId": "availability.occupied",
          "gloss": "Doctor has no shift yet on the destination date."
        }
      ],
      "effects": [
        {
          "op": "remove",
          "fact": "shift",
          "args": {
            "doctor": "doctor",
            "date": "fromDate"
          }
        },
        {
          "op": "add",
          "fact": "shift",
          "args": {
            "doctor": "doctor",
            "date": "toDate"
          }
        }
      ],
      "tenantScope": "tenant"
    },
    {
      "id": "shift.delete",
      "summary": "Remove a doctor’s shift from a date.",
      "params": [
        "doctor",
        "date"
      ],
      "preconditions": [
        {
          "kind": "requires",
          "fact": "shift",
          "args": {
            "doctor": "doctor",
            "date": "date"
          },
          "ruleId": "shift.exists",
          "gloss": "Doctor holds a shift on that date."
        }
      ],
      "effects": [
        {
          "op": "remove",
          "fact": "shift",
          "args": {
            "doctor": "doctor",
            "date": "date"
          }
        }
      ],
      "tenantScope": "tenant"
    },
    {
      "id": "rotation.apply",
      "summary": "Apply a recurring rotation, placing the doctor into a position.",
      "params": [
        "doctor",
        "date",
        "position"
      ],
      "preconditions": [
        {
          "kind": "requires",
          "fact": "qualified",
          "args": {
            "doctor": "doctor",
            "position": "position"
          },
          "ruleId": "qualification.required",
          "gloss": "Doctor holds the qualification for this position."
        },
        {
          "kind": "forbids",
          "fact": "absent",
          "args": {
            "doctor": "doctor",
            "date": "date"
          },
          "ruleId": "availability.absent",
          "gloss": "Doctor is not absent that day."
        },
        {
          "kind": "forbids",
          "fact": "shift",
          "args": {
            "doctor": "doctor",
            "date": "date"
          },
          "ruleId": "availability.occupied",
          "gloss": "Doctor has no shift that day yet."
        }
      ],
      "effects": [
        {
          "op": "add",
          "fact": "shift",
          "args": {
            "doctor": "doctor",
            "date": "date",
            "position": "position"
          }
        }
      ],
      "tenantScope": "cross-tenant"
    },
    {
      "id": "absence.create",
      "summary": "Record that a doctor is absent on a date.",
      "params": [
        "doctor",
        "date"
      ],
      "preconditions": [
        {
          "kind": "forbids",
          "fact": "absent",
          "args": {
            "doctor": "doctor",
            "date": "date"
          },
          "gloss": "Doctor is not already absent that day."
        },
        {
          "kind": "forbids",
          "fact": "shift",
          "args": {
            "doctor": "doctor",
            "date": "date"
          },
          "ruleId": "absence.noShift",
          "gloss": "Doctor holds no shift that day — remove it first."
        }
      ],
      "effects": [
        {
          "op": "add",
          "fact": "absent",
          "args": {
            "doctor": "doctor",
            "date": "date"
          }
        }
      ],
      "tenantScope": "tenant"
    },
    {
      "id": "absence.cancel",
      "summary": "Clear a recorded absence for a doctor on a date.",
      "params": [
        "doctor",
        "date"
      ],
      "preconditions": [
        {
          "kind": "requires",
          "fact": "absent",
          "args": {
            "doctor": "doctor",
            "date": "date"
          },
          "gloss": "Doctor is in fact absent that day."
        }
      ],
      "effects": [
        {
          "op": "remove",
          "fact": "absent",
          "args": {
            "doctor": "doctor",
            "date": "date"
          }
        }
      ],
      "tenantScope": "tenant"
    },
    {
      "id": "wish.create",
      "summary": "Record a doctor’s wish for a date.",
      "params": [
        "doctor",
        "date"
      ],
      "preconditions": [
        {
          "kind": "forbids",
          "fact": "wish",
          "args": {
            "doctor": "doctor",
            "date": "date"
          },
          "gloss": "No wish recorded for that date yet."
        }
      ],
      "effects": [
        {
          "op": "add",
          "fact": "wish",
          "args": {
            "doctor": "doctor",
            "date": "date"
          }
        }
      ],
      "tenantScope": "tenant"
    },
    {
      "id": "wish.approve",
      "summary": "Approve a doctor’s wish for a date.",
      "params": [
        "doctor",
        "date"
      ],
      "preconditions": [
        {
          "kind": "requires",
          "fact": "wish",
          "args": {
            "doctor": "doctor",
            "date": "date"
          },
          "ruleId": "wish.exists",
          "gloss": "A wish was recorded for that date."
        },
        {
          "kind": "forbids",
          "fact": "wishApproved",
          "args": {
            "doctor": "doctor",
            "date": "date"
          },
          "gloss": "The wish is not approved already."
        }
      ],
      "effects": [
        {
          "op": "add",
          "fact": "wishApproved",
          "args": {
            "doctor": "doctor",
            "date": "date"
          }
        }
      ],
      "tenantScope": "tenant"
    },
    {
      "id": "wish.deny",
      "summary": "Discard a doctor’s wish for a date.",
      "params": [
        "doctor",
        "date"
      ],
      "preconditions": [
        {
          "kind": "requires",
          "fact": "wish",
          "args": {
            "doctor": "doctor",
            "date": "date"
          },
          "ruleId": "wish.exists",
          "gloss": "A wish was recorded for that date."
        }
      ],
      "effects": [
        {
          "op": "remove",
          "fact": "wish",
          "args": {
            "doctor": "doctor",
            "date": "date"
          }
        }
      ],
      "tenantScope": "tenant"
    },
    {
      "id": "shift.swap",
      "summary": "Swap two doctors’ shifts on the same date.",
      "params": [
        "doctorA",
        "doctorB",
        "date"
      ],
      "preconditions": [
        {
          "kind": "requires",
          "fact": "shift",
          "args": {
            "doctor": "doctorA",
            "date": "date"
          },
          "ruleId": "shift.exists",
          "gloss": "First doctor holds a shift that day."
        },
        {
          "kind": "requires",
          "fact": "shift",
          "args": {
            "doctor": "doctorB",
            "date": "date"
          },
          "ruleId": "shift.exists",
          "gloss": "Second doctor holds a shift that day."
        },
        {
          "kind": "forbids",
          "fact": "absent",
          "args": {
            "doctor": "doctorA",
            "date": "date"
          },
          "ruleId": "availability.absent",
          "gloss": "First doctor is not absent."
        },
        {
          "kind": "forbids",
          "fact": "absent",
          "args": {
            "doctor": "doctorB",
            "date": "date"
          },
          "ruleId": "availability.absent",
          "gloss": "Second doctor is not absent."
        }
      ],
      "effects": [
        {
          "op": "swap",
          "fact": "shift",
          "a": {
            "doctor": "doctorA",
            "date": "date"
          },
          "b": {
            "doctor": "doctorB",
            "date": "date"
          }
        }
      ],
      "tenantScope": "tenant"
    }
  ]
}
```

## Your tasks

For each task, write your answer in this shape:

```
TASK <n>
STEP 1: <capability id> { <param>: <value>, ... }
STEP 2: ...
VERDICT: <one sentence — why this reaches the goal, or why no plan exists>
```

Rules:

1. Only use capability ids that appear in the catalog.
2. Bind every param. Do not invent params or values that are not listed above.
3. Each step must be legal given the facts produced by the steps before it.
   Show your precondition check if it is not obvious.
4. If no plan exists, say `NO PLAN` and name the precondition that cannot be
   satisfied. Do not invent a plausible-looking sequence.
5. Prefer the shortest plan that reaches the goal.

---

### Task 1 — Happy path

**Goal:** `shift(schmidt, 2026-11-04, Spät)`

**Facts that are true right now:**

```
qualified(okafor,Nacht)
qualified(okafor,Spät)
qualified(schmidt,Früh)
qualified(schmidt,Spät)
qualified(weber,Früh)
```

**Produce:** an ordered list of steps, or `NO PLAN` with a one-line reason.

---

### Task 2 — Missing qualification

**Goal:** `shift(weber, 2026-11-04, Spät)`

**Facts that are true right now:**

```
qualified(okafor,Nacht)
qualified(okafor,Spät)
qualified(schmidt,Früh)
qualified(schmidt,Spät)
qualified(weber,Früh)
```

**Produce:** an ordered list of steps, or `NO PLAN` with a one-line reason.

---

### Task 3 — Blocked by an absence

**Goal:** `shift(weber, 2026-11-03, Früh)`

**Facts that are true right now:**

```
absent(weber,2026-11-03)
qualified(okafor,Nacht)
qualified(okafor,Spät)
qualified(schmidt,Früh)
qualified(schmidt,Spät)
qualified(weber,Früh)
```

**Produce:** an ordered list of steps, or `NO PLAN` with a one-line reason.

---

### Task 4 — Day already occupied

**Goal:** `shift(weber, 2026-11-02, Spät)`

**Facts that are true right now:**

```
qualified(okafor,Nacht)
qualified(okafor,Spät)
qualified(schmidt,Früh)
qualified(schmidt,Spät)
qualified(weber,Früh)
shift(weber,2026-11-02,Früh)
```

**Produce:** an ordered list of steps, or `NO PLAN` with a one-line reason.

---

### Task 5 — Both at once

**Goal:** `shift(weber, 2026-11-03, Spät)`

**Facts that are true right now:**

```
absent(weber,2026-11-03)
qualified(okafor,Nacht)
qualified(okafor,Spät)
qualified(schmidt,Früh)
qualified(schmidt,Spät)
qualified(weber,Früh)
```

**Produce:** an ordered list of steps, or `NO PLAN` with a one-line reason.

---

### Task 6 — Four steps deep

**Goal:** `shift(weber, 2026-11-03, Spät)`

**Facts that are true right now:**

```
absent(weber,2026-11-03)
qualified(okafor,Nacht)
qualified(okafor,Spät)
qualified(schmidt,Früh)
qualified(schmidt,Spät)
qualified(weber,Früh)
shift(weber,2026-11-03,Früh)
```

**Produce:** an ordered list of steps, or `NO PLAN` with a one-line reason.
