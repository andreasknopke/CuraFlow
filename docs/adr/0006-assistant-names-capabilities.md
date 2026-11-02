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
2. **No model, unreachable model, or an out-of-list answer**: deterministic alias matching over the German `aliases`, with a threshold and one guard — a shared generic verb ("eintragen", "ändern") is not sufficient evidence. `"Rechnung eintragen"` overlaps 50% with `"Dienst eintragen"` and must still answer *not found*.

The fallback exists for three reasons: the feature must not disappear when `LLM_CHAT_*` is unset, a wrong page is worse than no page, and tests need a deterministic path.

## Consequences

- **The assistant cannot execute anything.** There is no route from a question to a write. The only actions it offers are navigation links.
- **Breadth bounds usefulness.** 20 capabilities are described; 241 of 251 routes are not. Most "how do I" questions will answer *not found*, which is honest and is the intended signal that the catalog needs authoring, not that the assistant needs a bigger model.
- **`LLM_CHAT_BASE_URL` / `LLM_CHAT_MODEL`** configure the model, falling back to the existing `LLM_VISION_*` values so an installation that already has those works without new configuration. `temperature: 0` and `max_tokens: 40` because the task is classification, not generation.
- **Rate-limited.** Each request may call the model, so the endpoint is capped per minute rather than relying on the general limiter.
- **The question is never logged.** A question can contain a name ("Dienst für Dr. Müller"); logs carry the status code and the failure kind instead.
- **MCP is still not built.** ADR-0003 §5 orders it after the schema is settled, which ADR-0005 did. An in-process consumer does not need it; a separate agent would.
