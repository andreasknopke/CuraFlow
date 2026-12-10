# Integration: CuraFlow capability catalog → Ticketsystem target workflow

Contract between the two repositories. CuraFlow owns the producer side; the
Ticketsystem consumes it to generate the **target** workflow (Soll-Flow).

This document is the interface, not an implementation. The consumer is free to
write the code however it likes, as long as it satisfies the properties here.

---

## 1. Why the catalog is consumed at all

The Ticketsystem has two different flows and they must not be confused:

| Flow | Source | Catalog role |
|---|---|---|
| **Current flow (Ist)** | transcripts, sessions, department knowledge | **none** — must not be injected |
| **Target flow (Soll)** | the catalog, with the current flow as context | **the source** |

The catalog says what CuraFlow can do. The transcripts say what a department
does today. Only the target flow needs both.

---

## 2. Producer contract

### Endpoints

```
GET {CURAFLOW_BASE_URL}/api/catalog         full catalog
GET {CURAFLOW_BASE_URL}/api/catalog/flow    projection for the target workflow
GET {CURAFLOW_BASE_URL}/api/catalog/index   projection for ticket analysis
```

All three are authenticated:

```
Authorization: Bearer <token>
```

The token is **either** a session JWT (a human reading the catalog) **or** the
service token from CuraFlow's `CATALOG_SERVICE_TOKEN` (the machine consumer).
Use the service token for the integration: a session JWT expires after 24 hours
and cannot hold a permanent connection open. See ADR-0004.

No `X-DB-Token` is needed. The catalog describes capabilities, so it is
identical for every tenant.

### Verified deployment state

Against `https://curaflow.opnwork.de`:

```
GET /health                      → 200
GET /api/definitely-not-a-route  → 404    unknown API paths fall through
GET /api/catalog                 → 401    router is mounted, auth refuses
GET /api/catalog/flow            → 401
GET /api/catalog/index           → 401
```

The 404/401 contrast is the proof that the routes exist. A missing route would
answer 404 like any unknown API path.

### `/api/catalog/flow` — the payload the consumer uses

```json
{
  "catalogVersion": 1,
  "capabilities": [
    {
      "id": "shift.assign",
      "label": "Dienst eintragen",
      "aliases": ["Dienst eintragen", "Mitarbeiter einteilen", "Besetzung"],
      "module": "schedule",
      "status": "verified",
      "tenantScope": "tenant",
      "summary": "Place a doctor into a position on a date."
    }
  ]
}
```

Field guarantees — the consumer may rely on these:

| Field | Type | Guarantee |
|---|---|---|
| `catalogVersion` | number | present; increments on breaking change |
| `capabilities` | array | present, may be empty |
| `id` | string | present, unique, stable across versions |
| `label` | string | present, German, human-facing |
| `aliases` | string[] | present, non-empty, German, includes the label |
| `module` | string | present, grouping key |
| `status` | string | one of `verified`, `draft`, `gap` |
| `tenantScope` | string | one of `tenant`, `cross-tenant`, `global` |
| `summary` | string | present, **English** |

The projection deliberately **omits** preconditions, effects and endpoints. The
target workflow asks *which function replaces this manual step*, not *may this
step be taken*. Adding them back would invite the model to reason about
availability instead of about replacement.

`status: "gap"` means the catalog knows this capability is not implemented. It
must never be presented as available.

---

## 3. Consumer contract

Three functions. Names and shapes are the interface; the bodies are the
implementer's choice.

### `fetchCatalog(options?) → Promise<{ catalog, reason }>`

```
options.force?: boolean      bypass the cache
returns.catalog: object|null the parsed payload from /api/catalog/flow
returns.reason:  string|null plain-language reason when catalog is null
```

**Properties that must hold:**

1. **Never throws.** Any failure — missing config, network error, timeout,
   non-200, malformed body — resolves with `{ catalog: null, reason }`.
2. **Distinguishes the failure modes.** At minimum: not configured, rejected by
   auth (401/403), other HTTP status, network unreachable, timeout, unexpected
   shape. Each gets its own message, because the operator's next action differs.
3. **Validates the shape, not just the status.** A 200 whose body lacks a
   `capabilities` array, or contains entries without a string `id`, is a
   failure. Returning `{ catalog: null }` is correct there.
4. **Caches briefly.** The catalog changes on deploy, not per request. A cache
   in the minutes range is right; `force` bypasses it.
5. **Strips trailing slashes** from the base URL before appending the path.
6. **Sends the token only when one is configured.** No `Authorization` header
   with an empty value.

**Configuration:**

| Variable | Meaning | Default |
|---|---|---|
| `CURAFLOW_BASE_URL` | e.g. `https://curaflow.opnwork.de` | — (absent disables) |
| `CURAFLOW_CATALOG_TOKEN` | service token or session JWT | — (absent = unauthenticated) |
| `CURAFLOW_CATALOG_TIMEOUT_MS` | request timeout | 8000 |
| `CURAFLOW_CATALOG_TTL_MS` | cache lifetime | 600000 |

Missing `CURAFLOW_BASE_URL` is a supported state, not an error: the flow
generation continues without capability mapping.

### `formatCatalog(catalog) → string`

Renders the catalog for a prompt. One line per capability:

```
- {id} ({module}): {label} / {alias} / {alias}
```

**Properties that must hold:**

1. **Only** id, German label, aliases, module. No preconditions, no effects, no
   endpoints, no `summary`.
2. De-duplicates aliases (the label is usually also the first alias).
3. Appends a marker for `status: "gap"`, so the model cannot mistake a known
   gap for an available function.
4. Returns `""` for `null`, `undefined`, or a payload without a `capabilities`
   array. Never throws.

### `buildSollUserPrompt(inputText, catalog) → string`

Assembles the user prompt.

**Properties that must hold:**

1. With a catalog: announces the function list, includes it, then includes
   `inputText` (the current-flow summary).
2. Without a catalog: states explicitly that no catalog is available, forbids
   invented ids, and requires every step to be marked as a gap with a reason.
3. `inputText` appears verbatim.

### The system prompt is part of the interface

The expected output shape is a contract with the model, so the prompt text
matters more than its location.

**Required behaviours in the system prompt:**

- Output is JSON only, no markdown, no code fences.
- Shape: `{ zusammenfassung, schritte[], offene_punkte[] }`.
- Each step: `{ ist, soll, funktion, rolle, begruendung }`.
- `funktion` is exactly one of: an `id` from the supplied catalog, `"gap"`, or
  `"manuell"`.
- German output.
- **Hard rule:** never invent a function id. A step with no matching function
  is `"gap"` with a one-sentence explanation of what is missing.
- A step that stays human work is `"manuell"` with the role.

Rationale, for whoever maintains this later: a plausible target workflow with
made-up features is worse than an honest gap, because it reads like a
commitment in a consulting conversation.

---

## 4. Acceptance criteria

Behaviours, not implementation. A consumer is correct when all of these hold.

**Formatting**
- one line per capability, id first
- German label and aliases present, English summary absent
- `gap` capabilities visibly marked
- `null`, `undefined` and `{capabilities: "no"}` all yield `""`
- duplicate aliases collapse to one

**Prompt**
- with catalog: function list announced and included, input text included,
  `"gap"` and `"manuell"` both named as allowed values
- without catalog: absence stated, no ids present, invented ids forbidden
- system prompt forbids invented functions and defines the three `funktion`
  values

**Client**
- accepts a well-formed payload; rejects `null`, a non-array `capabilities`,
  and entries without a string `id`
- missing base URL → `catalog: null` with a reason naming the variable
- 401/403 → distinct message about rejected access
- other non-200 → message naming the status
- network error → message saying unreachable
- response that is not JSON → `catalog: null`
- trailing slash in base URL produces the correct request path
- no `Authorization` header when no token is configured
- `Bearer <token>` when one is
- second call within the TTL does not hit the network
- `force` bypasses the cache

**Testability**
- all of the above runnable without a live CuraFlow, by stubbing global `fetch`

---

## 5. Traps

These cost time in the original implementation; recording them so they are not
rediscovered.

**Async test helpers must await the body.** A helper that restores environment
variables or `fetch` synchronously in `finally` restores them *before* the async
body runs. The result is four failures that look like bugs in the code under
test. Await `fn()` inside `finally`.

**Do not add preconditions to the prompt.** The projection omits them on
purpose. Re-adding them makes the model reason about legitimately-takeable
steps instead of replacements, and the output stops being a target workflow.

**Do not soften the anti-invention rule.** `gap` and `manuell` are correct
answers. A model that returns a full workflow with no gaps on a 10-capability
catalog has almost certainly invented something.

**Only `server/dist` ships in CuraFlow.** The artifacts are imported rather than
read from disk so `tsc` copies them. This is producer-side and does not affect
the consumer, but it explains why the endpoint serves committed bytes rather
than assembling per request.

---

## 6. Not part of this contract

Still unbuilt, deliberately:

1. **The route** that triggers target-flow generation
   (`POST /api/projects/:projectId/soll-flow`, or a `mode` on the existing
   `flow-summary` route).
2. **The target BPMN variant** — a `capability.id` or `gap` per `userTask`.
   Only the current-state BPMN prompt exists.
3. **The UI** in `templates/project-flow.ejs`.

---

## 7. Decisions the consumer must not make alone

**Durable access — settled.** A session JWT expires after 24 hours, which is why
one stored in an environment variable works yesterday and fails today. CuraFlow
now accepts an opaque service token (`CATALOG_SERVICE_TOKEN`) on the three
catalog routes only, compared in constant time and ignored when shorter than 32
characters. The decision and its rejected alternatives are in ADR-0004.

Operationally: the same value goes into CuraFlow's `CATALOG_SERVICE_TOKEN` and
Ticketsystem's `CURAFLOW_CATALOG_TOKEN`. Rotating it means deploying both sides;
there is no expiry that will surprise you in between.

**Coverage.** The catalog holds **10 capabilities** (1 `verified`, 9 `draft`)
and claims **4 of 250 routes**. A target workflow generated today will mark most
steps as `gap`. That is correct and shows the holes — but it is not a convincing
demo. A presentation needs a wider catalog first, which is CuraFlow work, not
Ticketsystem work.
