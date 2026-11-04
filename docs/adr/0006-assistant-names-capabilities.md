# ADR-0006 — The assistant names a capability; it never describes one from memory

- **Status:** Accepted
- **Date:** 2026-11-02
- **Context:** ADR-0002 (§ `ui` anchors out of scope); ADR-0003 §4–5 (navigator projection, in-process consumer); ADR-0005 (`ui` anchors and the anchor gate); `server/catalog/guide.ts`; `server/assistant/answer.ts`

ADR-0003 settled *which* projection the chatbot reads. This ADR settles what the chatbot is allowed to say, and where the words come from.

## Decision

The in-app assistant answers exactly one question — *"where do I find this function, and what do I do there?"* — and it gets every word of the answer from the catalog.

**The model disambiguates. It does not write the answer.** Its entire output is one id from a closed candidate list, or `null`. The label, the module, the page and the steps are read from the generated navigator artifact, which `catalog:check` gates. An id that is not in the candidate list is treated as `null`, never as an answer.

Two consequences, both deliberate:

- A model that hallucinates cannot put an invented page or button in front of a user. The worst it can do is pick the wrong *real* capability, which is a visible, correctable mistake.
- The answer text is reviewable. Correcting a step means editing `server/catalog/guide.ts`, not re-prompting and hoping.

## Why not let the model write the instructions

It would read better an hour longer, and then rot. Every prompt-driven instruction is unversioned prose that no gate can falsify: nothing would catch a step naming a button that was renamed two months ago. That is exactly the failure ADR-0002 identified in `docs/API.md` and the Postman collections, and the reason `ui` anchors were gated against `pages.config.ts` in ADR-0005.

A fluent, wrong answer is worse than a terse, right one — and it is worse in the specific way that matters here: the user follows it and gets stuck.

## Why the guide is a separate source

`server/catalog/guide.ts` holds `steps` and an optional `note`, keyed by capability id. It is not part of `capabilities.ts` because the two change for different reasons:

| Source | Changes when |
|---|---|
| `capabilities.ts` | the domain changes — a rule gains a severity, an endpoint moves |
| `guide.ts` | the UI is reworded — a button is renamed, a tab moves |

Keeping them apart means a wording fix does not touch the artifact Ticketsystem consumes, and a rule change does not require re-reading instructions. Only the `navigator` projection joins them; `flow` and `index` never see this file, because a consumer in another repository does not click buttons here.

The gate is the same shape as the others: every key must name a real capability, so a renamed capability cannot leave instructions behind. Coverage is *reported*, not enforced — a capability may be real and still lack verified steps, and pretending otherwise would push authors to write plausible prose.

## Why the fallback is alias matching, not an error

Two mechanisms, one contract:

1. **Model configured**: it picks from the closed list. Primary path.
2. **No model, unreachable model, or an out-of-list answer**: deterministic alias matching over the German `aliases`.

The fallback exists for three reasons: the feature must not disappear when `LLM_CHAT_*` is unset, a wrong page is worse than no page, and tests need a deterministic path.

### The fallback refuses rather than guesses

The first version of this matcher answered confidently and wrongly. `"Wo kündige ich einen Mitarbeiter?"` resolved to `staff.qualify` and `"Wie ändere ich mein Passwort?"` to `staff.update` — both functions that do not exist in the catalog at all. The causes were a raw substring test (`stem("ändere")` = `"ande"` matched inside `"andern"`) and a tie of six capabilities at 0.50 where the first one won.

Three guards replaced it, each measured rather than argued:

- **Stem, do not truncate.** German endings (`-en`, `-er`, `-e`, `-s`…) are stripped, so `tragen`/`trage` agree but `andere` no longer matches `andern` by coincidence.
- **Evidence must discriminate.** A token's document frequency is measured against the catalog: `"mitarbeiter"` and `"dienst"` match most of it and carry no information, while `"zertifikat"` narrows it to one. A match needs at least one token that is not a generic verb and not catalogue-wide. This replaces a hand-written list of verbs to ignore, which could never have been complete.
- **A tie is not an answer.** `"Wie beantrage ich Urlaub?"` scores equally for recording an absence and for setting an entitlement; picking the first is a coin flip. Ties become suggestions. The one exception is a strong tie (≥ 0.75) where exactly one candidate's *label* contains the matched word — `"Arbeitsplatz anlegen"` is the workplace capability's own name, while `"Arbeitsplatz"` merely appears in a shift alias.

Cost: the fallback now refuses some questions the model answers trivially, including `"Wo trage ich einen Dienst ein?"`, which ties between assign, move and delete. The UI shows the three as suggestions. That is the intended trade — `server/__tests__/assistant.test.ts` pins it as a table of questions with expected ids or `null`, so the matcher cannot drift back toward confident guesses.

The lesson worth keeping: `aliases` is not only prompt material. It is the fallback's entire vocabulary, which makes enriching it real work rather than cosmetics — `krankschreiben` was added for exactly that reason.

## Guide steps cite controls, and the citation is gated

A step used to describe a control in prose: „Klicke auf „Hinzufügen"". The real button says „Teammitglied hinzufügen", so the instruction pointed at nothing. The same error appeared twice more within a day — „Öffne Urlaub" for a menu entry called „Abwesenheiten", and „Dienstplan" for a page called „Wochenplan". Prose that nobody can check does not converge.

Steps therefore carry markers, one level finer than the `ui` page anchor:

| Marker | Means | Rendered as |
|---|---|---|
| `{{button:Teammitglied hinzufügen}}` | a labelled button | a button-shaped chip |
| `{{tab:Qualifikationen}}` | a tab in the page | a tab-shaped chip |
| `{{menu:Exportieren/Drucken}}` | a menu trigger | a chip |
| `{{icon:Settings2}}` | a symbol-only button | the actual icon |

The chip is the point: a reader who is told to look for a small gear recognises it faster than one who reads „Zahnrad". For symbol-only controls the icon *is* the instruction.

`catalog:check` verifies the citation: a `button` label must be the text of a real `<Button>`, a `tab` label the text of a real `<TabsTrigger>`, an `icon` a real lucide-react export. Splitting by element matters — „Hinzufügen" does exist in the app, as a `SelectItem` and as a `div` heading, so a flat string set would accept it for a button that says something else.

Two honest limits:

- **A label assembled at runtime cannot be cited.** The roster email button reads `{servicesCaption} senden`, which follows a renameable section name; the step therefore describes it instead of quoting it, and the gate is not asked to prove a string that does not exist statically.
- **A wrong choice among real labels is not caught.** If „Speichern" is cited where the button says „Sichern", both are real `<Button>` texts somewhere, and the gate cannot tell which one is on that page. It catches inventions, not mis-selections — which is the class that actually happened.

### An icon needs three checks, and the first one is not enough

Icons are worse than labels here, because several lucide glyphs mean roughly the same thing. The first version of the workplace entry cited `Settings2` — a gear-ish name — for a toolbar button that renders `<Settings />`. Both are real exports, both are rendered somewhere in the app, and the step looked right in review. The chip showed the wrong symbol, which is the one thing a visual aid must not do.

Three checks now run, each catching a different mistake:

| Check | Catches |
|---|---|
| the name is a lucide export | a typo such as `Gear` |
| the name is in `ICON_MAP` in the widget | a valid export the widget cannot draw, which would render a red `?` |
| some component that renders the icon also contains the step's quoted dialog or heading | a valid, drawable icon that belongs to a different control |

The third one is what distinguishes `Settings` from `Settings2`: the step quotes „Konfiguration: Arbeitsplätze & Dienste", that string lives in `WorkplaceConfigDialog.tsx`, and only the icon that file actually renders can satisfy both. Verified by mutation — citing `Settings2`, `SlidersHorizontal` and (with a temporary map entry) `Eye` each fail with a different message.

That check is why the step must quote the dialog or heading it leads to. An icon citation without one is rejected outright: the symbol then cannot be verified at all.

### The browser check, and what it is allowed to claim

Everything above reads source text. That is a weaker claim than the one the guide makes: a label can exist three files away and still be the wrong instruction, which is precisely how `Settings2` shipped for a button that renders `<Settings />`.

`npm run catalog:e2e:generate` therefore emits two Playwright specs from the navigator artifact, and `catalog:check` fails if they are stale:

- **`controls.spec.ts`** — for every cited control, navigate to the capability's page and assert a control with that accessible name is visible. Icons are located by the class lucide puts on the rendered element (`lucide-settings`), so symbol-only buttons are checked rather than skipped. Class matching is by whole token, so `lucide-settings` does not match `lucide-settings2`.
- **`pages.spec.ts`** — every page a capability claims renders for an admin. The cheapest way to catch a capability anchored to a page that no longer exists.

Three properties make this trustworthy rather than decorative:

- **Admin session.** Generated with the seeded admin `storageState`. A read-only account would fail for the wrong reason: `!isReadOnly` gates several of the cited buttons.
- **Generated, not written.** A human editing these files is editing a test to match a bug. The gate rejects it.
- **A dialog-only control failing is correct feedback.** If a step cites something that only exists after opening a dialog, the guide is missing the step that opens it. The spec header says so, so the failure is not misread as a flake.

The claim stays narrower than "the instructions work". It proves the control is on the page; it does not prove the sequence reaches the goal, that the aliases match staff vocabulary, or that the permission suits the role. Those remain on the review sheet, and the sheet says so in the same table it always had — updated, because "is it the button on that page" is now checked rather than assumed.

Steps that could not be verified were removed rather than invented: `shift.delete` has no guide entry, because the board offers „Tag leeren" and „Zeile leeren" (both multi-entry) and no single-entry affordance was found. The gate reports it as a gap, which is the honest state.

### A wrong answer is reportable in one click

Every gate in this document checks the catalog. None of them can tell that an answer was wrong *for this user, on this screen* — the aliases may not match how a department talks, the steps may assume a setting that tenant disabled, or the model may have picked a real capability that does not fit. The only reliable detector is the person who just got the answer.

So each answer carries a report link that opens the existing bug-report dialog pre-filled with:

- the question, verbatim
- the capability id, label, page and status
- the steps **as they were displayed**, with markers resolved, so a catalog edit between the answer and the report cannot make the report describe something else
- the mechanism (`llm` or `alias`) and the catalog version

Two constraints shaped this:

- **It reuses the existing dialog.** A second reporting path would need its own routing, its own system info and its own error handling, and the two would drift. `TicketDialog` gained a generic `initialContext` beside its existing `initialError`, and the layout owns the state.
- **Nothing is sent automatically.** The text lands in an editable textarea. The rule that questions are never logged still holds — a log is written without the user's knowledge, whereas this message is visible, editable and sent on purpose. That distinction is why quoting the question here is acceptable and logging it in the server is not.

The link appears in both answer states. "Nothing found" is also a wrong answer when the function exists, so it gets the same escape with wording that says so, and the report then asks which function was meant.

## Consequences

- **The assistant cannot execute anything.** There is no route from a question to a write. The only actions it offers are navigation links.
- **Breadth bounds usefulness.** 20 capabilities are described; 241 of 251 routes are not. Most "how do I" questions will answer *not found*, which is honest and is the intended signal that the catalog needs authoring, not that the assistant needs a bigger model.
- **`LLM_CHAT_BASE_URL` / `LLM_CHAT_MODEL`** configure the model, falling back to the existing `LLM_VISION_*` values so an installation that already has those works without new configuration. `temperature: 0` because the task is classification. `max_tokens` is 256, not the 40 that shipped first: a short preamble is enough to push a 40-token answer past the limit, and a truncated JSON string parses as garbage — indistinguishable from a model that ignored the format.
- **`LLM_CHAT_API_KEY`** is sent as `Authorization: Bearer …`, and only when it is set. A local vLLM takes no auth, and an empty bearer header is a worse signal than none at all. It falls back to `LLM_VISION_API_KEY` for the same reason as the URL and model.
- **A silent fallback needs a diagnostic.** Every model failure used to end in the same observable state — a 200 with `source: "alias"` — so a missing variable, a 404 from a wrong base URL or model name, a rejected key and a timeout were indistinguishable without log access. `GET /api/assistant/status` (admin only) performs a live probe with a fixed question and returns the specific cause, the way `catalog-status` does in Ticketsystem. The key is never returned; the base URL and model name are, because they are the likeliest typo.

  The base URL is not normalised. Providers disagree about a `/v1` suffix — DeepSeek documents `https://api.deepseek.com`, vLLM and OpenAI expect `/v1` — and guessing would break the half it guessed wrong for. The operator sets what their provider documents, and a 404 names both conventions rather than asserting one.
- **Rate-limited.** Each request may call the model, so the endpoint is capped per minute rather than relying on the general limiter.
- **The question is never logged.** A question can contain a name ("Dienst für Dr. Müller"); logs carry the status code and the failure kind instead.
- **MCP is still not built.** ADR-0003 §5 orders it after the schema is settled, which ADR-0005 did. An in-process consumer does not need it; a separate agent would.
