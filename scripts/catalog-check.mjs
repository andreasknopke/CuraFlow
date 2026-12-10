#!/usr/bin/env node
/**
 * Verifies the catalog against its sources. Exits non-zero on any failure.
 *
 *   npm run catalog:check
 *
 * Gates (ADR-0002 + ADR-0003):
 *
 *   1. Artifact gate    — regenerating produces byte-identical files.
 *   2. Rule gate        — every cited ruleId, and every unmodelledRules entry,
 *                         names a rule declared in the RULES registry.
 *   3. Permission gate  — every requiredPermission is a PERMISSION_KEYS value.
 *   4. Route gate       — every endpoints entry names a route that is declared,
 *                         and no declared route is silently unclaimed.
 *   5. Severity gate    — a validation precondition carries the rule's severity.
 *
 * The registry is read from source text rather than imported, because `src/`
 * is a separate compilation unit from `server/` (see ADR-0001). Reading text is
 * weaker than importing, but it is a real check and needs no build step.
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import { buildSpecs } from './catalog-e2e.mjs';
import {
    declaredHeadings,
    declaredIconUsages,
    declaredIcons,
    declaredPages,
    declaredRoutes,
    declaredUiLabels,
    generatedDir,
    loadAmbiguities,
    loadAudience,
    loadCatalog,
    loadGuide,
    loadJsonSchema,
    loadValidator,
    pageLabelReader,
    permissionLabelReader,
    renderableIcons,
    repoRoot,
    toCatalogJson,
    toFlowProjection,
    toIndexProjection,
    toMarkdown,
    toNavigatorProjection,
    toReviewSheet,
    toVerificationQuestions,
    readCheckedIds,
} from './catalog-lib.mjs';

const failures = [];
const checks = [];

/**
 * Records one gate.
 *
 * A gate may be async — reading headings needs the TypeScript parser, which is
 * a dynamic import. The placeholder keeps the report in declaration order while
 * the promise is outstanding, and `pending` is awaited before anything is
 * printed or the exit code is decided.
 */
const pending = [];

function check(name, fn) {
    const record = (detail) => checks.push({ name, ok: true, detail });
    const fail = (error) => {
        checks.push({ name, ok: false, detail: error.message });
        failures.push(`${name}: ${error.message}`);
    };

    try {
        const detail = fn();
        if (detail && typeof detail.then === 'function') {
            const slot = { name, ok: false, detail: '…' };
            checks.push(slot);
            pending.push(detail.then(
                (value) => { slot.ok = true; slot.detail = value; },
                (error) => {
                    slot.detail = error.message;
                    failures.push(`${name}: ${error.message}`);
                },
            ));
            return;
        }
        record(detail);
    } catch (error) {
        fail(error);
    }
}

function read(relative) {
    return fs.readFileSync(path.join(repoRoot, relative), 'utf8');
}

/**
 * The literal UI strings a step quotes, i.e. the dialog or heading it leads to.
 *
 * Only „…“ counts. `**…**` is a page name, and a page name appears in many
 * components — using it as an anchor let `Settings2` pass a check it should have
 * failed, because the word "Wochenplan" sits in the same file.
 */
function quotedPhrases(step) {
    return [...step.matchAll(/„([^“”]{4,80})[“”]/g)].map((m) => m[1].trim());
}

/* ── Source facts, read once ─────────────────────────────────────────────── */

const rulesDir = 'src/components/validation/rules';
const registrySource = read(`${rulesDir}/index.ts`);

/** `readonly id = 'x'` per rule file, plus `readonly severity = 'y'`. */
const ruleFacts = {};
for (const file of fs.readdirSync(path.join(repoRoot, rulesDir))) {
    if (!file.endsWith('.ts') || file === 'index.ts' || file === 'ValidationRule.ts') continue;
    const source = read(`${rulesDir}/${file}`);
    const id = source.match(/readonly id = '([^']+)'/)?.[1];
    const severity = source.match(/readonly severity = '([^']+)'/)?.[1];
    if (id && severity) ruleFacts[id] = severity;
}

const registeredRules = new Set(
    [...registrySource.matchAll(/new (\w+Rule)\(\)/g)].map((m) => m[1]),
);

const permissionKeys = new Set(
    [...read('server/utils/permissions.ts').matchAll(/'can_[a-z_]+'/g)].map((m) => m[0].slice(1, -1)),
);

/* ── Gates ───────────────────────────────────────────────────────────────── */

const catalog = await loadCatalog();
const guide = await loadGuide();
const ambiguities = await loadAmbiguities();
const { audienceOf, declaredIds: declaredAudienceIds } = await loadAudience();
const routes = declaredRoutes();
const pages = declaredPages();
const uiLabels = await declaredUiLabels();
const icons = declaredIcons();
const iconUsages = declaredIconUsages();
const renderable = renderableIcons();
const catalogJson = toCatalogJson(catalog);
const validator = await loadValidator();
const e2eSpecs = await buildSpecs();

const expected = {
    'catalog.json': catalogJson,
    'catalog.schema.json': await loadJsonSchema(),
    'catalog.flow.json': toFlowProjection(catalog),
    'catalog.index.json': toIndexProjection(catalog),
    'catalog.navigator.json': toNavigatorProjection(catalog, guide, audienceOf),
    'catalog.md': toMarkdown(catalog),
};

/**
 * The review sheet lives outside `generated/` because a human reads it, not a
 * consumer. It is still an artifact: stale review text is worse than none,
 * because it invites a verdict on a version that no longer exists.
 */
const REVIEW_SHEET = path.join(repoRoot, 'docs', 'catalog-review.md');

/**
 * The manual probe list, same reasoning as the review sheet: it is read by a
 * person, and a stale one sends them to test wording that no longer exists.
 */
const QUESTIONS_SHEET = path.join(repoRoot, 'docs', 'catalog-questions.md');

check('artifact: generated files match committed files', () => {
    const stale = [];
    for (const [name, value] of Object.entries(expected)) {
        const file = path.join(generatedDir, name);
        const want = typeof value === 'string' ? value : `${JSON.stringify(value, null, 2)}\n`;
        const have = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
        if (have !== want) stale.push(name);
    }
    if (stale.length) throw new Error(`stale: ${stale.join(', ')} — run npm run catalog:generate`);

    const reviewWant = `${toReviewSheet(catalog, guide, audienceOf)}\n`;
    const reviewHave = fs.existsSync(REVIEW_SHEET) ? fs.readFileSync(REVIEW_SHEET, 'utf8') : null;
    if (reviewHave !== reviewWant) stale.push('docs/catalog-review.md');

    const questionsHave = fs.existsSync(QUESTIONS_SHEET) ? fs.readFileSync(QUESTIONS_SHEET, 'utf8') : null;
    // The ticks are the reader's, not the catalog's, so the expected text has to
    // carry them too — otherwise keeping a tick would fail this gate.
    const questionsWant = `${toVerificationQuestions(catalog, guide, readCheckedIds(questionsHave), ambiguities, audienceOf)}\n`;
    if (questionsHave !== questionsWant) stale.push('docs/catalog-questions.md');

    if (stale.length) {
        throw new Error(
            `stale: ${stale.join(', ')} — run npm run catalog:generate && npm run catalog:review `
            + '&& npm run catalog:questions',
        );
    }
    return `${Object.keys(expected).length + 2} files`;
});

/**
 * Every entry must say who can find and use it.
 *
 * The assistant answers "where is this?" — useless when the reader may not go
 * there. What is checkable is not the *truth* of the statement (only a human can
 * see whether a button is behind `!isReadOnly`), but its *shape*: it is either
 * derived from a field that provably implies admin, or it is a written decision.
 * A silent default is what this gate removes: without it, a new entry would
 * default to "Alle angemeldeten Benutzer" and be wrong for every admin-only
 * control — the same confident-wrong-answer class as a bad alias.
 *
 * Also checked, because the labels are duplicated across the compilation
 * boundary (ADR-0001): the German permission labels here must match
 * `src/lib/permissions.ts`, or the answer names a permission under a name the
 * settings screen does not use.
 */
check('audience: every entry states who may use it', async () => {
    const problems = [];
    const declared = new Set(declaredAudienceIds);

    for (const capability of catalog.capabilities) {
        const audience = audienceOf(capability);

        if (!audience) {
            problems.push(`${capability.id}: no audience (declare it in server/catalog/audience.ts)`);
            continue;
        }
        if (!audience.label?.trim()) problems.push(`${capability.id}: audience without a label`);

        // A declared permission implies the admin role — `hasPermission()` returns
        // false for every other role. Claiming "everyone" here would be a lie the
        // gate can catch exactly.
        if (capability.requiredPermission && audience.kind !== 'admin') {
            problems.push(`${capability.id}: has a permission but claims "${audience.kind}"`);
        }
        // The Admin page is behind `!isReadOnly` in the sidebar; nothing on it can
        // be found by a non-admin, whoever the route would allow.
        if (capability.ui === 'Admin' && audience.kind !== 'admin') {
            problems.push(`${capability.id}: lives on the Admin page but claims "${audience.kind}"`);
        }

        // A hand-made decision for something already derivable is dead weight and
        // a second place to drift: the derived answer would win anyway.
        if (declared.has(capability.id) && (capability.requiredPermission || capability.ui === 'Admin')) {
            problems.push(`${capability.id}: audience declared although it is derivable`);
        }
    }

    const ids = new Set(catalog.capabilities.map((c) => c.id));
    for (const id of declared) {
        if (!ids.has(id)) problems.push(`audience declared for "${id}", which is no capability`);
    }

    // The permission name in an answer has to be the name the settings screen
    // shows, so every key used by the catalog needs a label in the frontend map.
    const labelOf = permissionLabelReader();
    for (const capability of catalog.capabilities) {
        const permission = capability.requiredPermission;
        if (!permission) continue;
        if (!labelOf(permission)) problems.push(`no German label for permission "${permission}"`);
    }
    for (const key of permissionKeys) {
        if (!labelOf(key)) problems.push(`permission "${key}" has no label in src/lib/permissions.ts`);
    }

    if (problems.length) {
        throw new Error(`${problems.join('; ')} — every answer must say who can use it`);
    }
    const byKind = new Map();
    for (const capability of catalog.capabilities) {
        const kind = audienceOf(capability)?.kind;
        byKind.set(kind, (byKind.get(kind) ?? 0) + 1);
    }
    const summary = [...byKind.entries()].map(([kind, count]) => `${count} ${kind}`).join(', ');
    return `${catalog.capabilities.length} entries (${summary}), ${declared.size} declared by hand`;
});

/**
 * The browser specs are generated from the same artifact, so they can promise
 * coverage they no longer have. Committed and gated for the same reason as the
 * review sheet: a stale test is worse than a missing one, because it looks like
 * proof.
 */
check('e2e: generated browser specs match the catalog', () => {
    const stale = [];
    for (const { file, content } of e2eSpecs) {
        const have = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
        if (have !== content) stale.push(path.relative(repoRoot, file));
    }
    if (stale.length) {
        throw new Error(`stale: ${stale.join(', ')} — run npm run catalog:e2e:generate`);
    }
    return `${e2eSpecs.length} files`;
});

check('schema: the catalog satisfies its own published schema', () => {
    const result = validator.safeParse(catalogJson);
    if (!result.success) {
        const issue = result.error.issues[0];
        throw new Error(
            `${result.error.issues.length} violation(s) — ${issue.path.join('.')}: ${issue.message}`,
        );
    }
    return `${catalogJson.capabilities.length} capabilities validated`;
});

check('rule: every cited ruleId exists in RULES', () => {
    const cited = new Set();
    const unknown = [];
    for (const c of catalog.capabilities) {
        for (const p of c.preconditions) {
            if (p.kind !== 'validation') continue;
            cited.add(p.ruleId);
            if (!ruleFacts[p.ruleId]) unknown.push(`${c.id} -> ${p.ruleId}`);
        }
        for (const r of c.unmodelledRules ?? []) {
            cited.add(r);
            if (!ruleFacts[r]) unknown.push(`${c.id} -> ${r} (unmodelled)`);
        }
    }
    if (unknown.length) throw new Error(`unknown rules: ${unknown.join(', ')}`);
    return `${cited.size} distinct rules cited`;
});

check('rule: no rule class is missing the registry', () => {
    const classes = Object.keys(ruleFacts).length;
    const missing = [...registeredRules].filter((name) => {
        const source = read(`${rulesDir}/${name}.ts`);
        return !/readonly id = '/.test(source);
    });
    if (missing.length) throw new Error(`rules without an id: ${missing.join(', ')}`);
    return `${classes} rule classes, ${registeredRules.size} registered`;
});

check('rule: every registered rule is cited or listed as unmodelled', () => {
    const cited = new Set();
    for (const c of catalog.capabilities) {
        for (const p of c.preconditions) if (p.kind === 'validation') cited.add(p.ruleId);
        for (const r of c.unmodelledRules ?? []) cited.add(r);
    }
    const uncovered = [...Object.keys(ruleFacts)].filter((r) => !cited.has(r));
    if (uncovered.length) {
        throw new Error(`registered but unclaimed: ${uncovered.join(', ')}`);
    }
    return 'all 9 rules claimed';
});

check('severity: validation preconditions carry the rule severity', () => {
    const wrong = [];
    for (const c of catalog.capabilities) {
        for (const p of c.preconditions) {
            if (p.kind !== 'validation') continue;
            if (ruleFacts[p.ruleId] !== p.severity) {
                wrong.push(`${c.id}: ${p.ruleId} is ${ruleFacts[p.ruleId]}, catalog says ${p.severity}`);
            }
        }
    }
    if (wrong.length) throw new Error(wrong.join('; '));
    return 'all severities agree with the rules';
});

check('permission: requiredPermission is a PERMISSION_KEYS value', () => {
    const bad = catalog.capabilities
        .filter((c) => c.requiredPermission && !permissionKeys.has(c.requiredPermission))
        .map((c) => `${c.id} -> ${c.requiredPermission}`);
    if (bad.length) throw new Error(`unknown permissions: ${bad.join(', ')}`);
    return `${permissionKeys.size} known keys`;
});

check('rule: every emitted ruleId is either its class id or a registered rule', () => {
    // A rule may emit violations under an id other than its own. Those ids are
    // invisible to the registry, so the catalog can never cite them and no
    // severity check covers them. This gate surfaces new ones; the list below
    // records the known one until it is fixed or made a first-class rule.
    const KNOWN_UNDECLARED = new Set(['timeslot_weekday']);

    const undeclared = [];
    for (const file of fs.readdirSync(path.join(repoRoot, rulesDir))) {
        if (!file.endsWith('.ts') || file === 'index.ts' || file === 'ValidationRule.ts') continue;
        const source = read(`${rulesDir}/${file}`);
        const classId = source.match(/readonly id = '([^']+)'/)?.[1];
        for (const m of source.matchAll(/ruleId:\s*'([^']+)'/g)) {
            const emitted = m[1];
            if (emitted === classId) continue;
            if (ruleFacts[emitted]) continue;
            if (KNOWN_UNDECLARED.has(emitted)) continue;
            undeclared.push(`${file} emits ${emitted}, which is neither its id nor registered`);
        }
    }
    if (undeclared.length) throw new Error(undeclared.join('; '));
    return `${KNOWN_UNDECLARED.size} known undeclared id(s), nothing new`;
});

check('route: every endpoints entry names a declared route', () => {
    const missing = [];
    for (const c of catalog.capabilities) {
        for (const e of c.endpoints) {
            if (!routes.has(e)) missing.push(`${c.id} -> ${e}`);
        }
    }
    if (missing.length) throw new Error(`unknown routes: ${missing.join(', ')}`);
    return `${routes.size} routes declared`;
});

check('anchor: every ui names a page declared in pages.config.ts', () => {
    const missing = catalog.capabilities
        .filter((c) => c.ui && !pages.has(c.ui))
        .map((c) => `${c.id} -> ${c.ui}`);
    if (missing.length) throw new Error(`unknown pages: ${missing.join(', ')}`);

    // A capability that no page shows cannot answer "where do I find this".
    // Reported, not failed: a gap is legitimately nowhere.
    const unhoused = catalog.capabilities.filter((c) => !c.ui).map((c) => c.id);
    const note = unhoused.length ? `, ${unhoused.length} without a page (${unhoused.join(', ')})` : '';
    return `${pages.size} pages declared${note}`;
});

check('guide: every guide entry names a real capability', () => {
    const ids = new Set(catalog.capabilities.map((c) => c.id));
    const orphaned = Object.keys(guide).filter((id) => !ids.has(id));
    if (orphaned.length) {
        throw new Error(
            `guide entries for unknown capabilities: ${orphaned.join(', ')} — `
            + 'a renamed capability leaves its instructions behind',
        );
    }
    const empty = Object.entries(guide)
        .filter(([, entry]) => !Array.isArray(entry.steps) || entry.steps.length === 0)
        .map(([id]) => id);
    if (empty.length) throw new Error(`guide entries without steps: ${empty.join(', ')}`);

    // Coverage is reported, not enforced: a capability may be real and still
    // not have verified instructions yet, which is the honest state.
    const undocumented = catalog.capabilities
        .filter((c) => !guide[c.id])
        .map((c) => c.id);
    const note = undocumented.length
        ? `, ${undocumented.length} without steps (${undocumented.join(', ')})`
        : '';
    return `${Object.keys(guide).length} entries${note}`;
});

/**
 * A prerequisite may only point at a capability that exists.
 *
 * The prerequisite is how a first-time user learns that a function needs
 * something created first ("there has to be a Mitarbeiter to drag"). Writing it
 * as a reference rather than repeated prose is what lets the answer name the
 * function that creates the missing thing — and what makes a rename break the
 * build instead of leaving a prerequisite pointing at nothing.
 *
 * Two failures are rejected:
 *
 * - an id that is not in the catalog (renamed or removed target);
 * - a self-reference, which says "to do X you must have done X" and is never
 *   what the author meant.
 */
check('guide: every prerequisite names a real capability', () => {
    const ids = new Set(catalog.capabilities.map((c) => c.id));
    const problems = [];
    let links = 0;
    let texts = 0;

    for (const [id, entry] of Object.entries(guide)) {
        for (const prerequisite of entry.prerequisites ?? []) {
            if (!prerequisite.capability) {
                if (!prerequisite.text || prerequisite.text.trim().length === 0) {
                    problems.push(`${id}: prerequisite without text or capability`);
                } else {
                    texts += 1;
                }
                continue;
            }

            links += 1;
            if (!ids.has(prerequisite.capability)) {
                problems.push(`${id}: prerequisite "${prerequisite.capability}" is no capability`);
            }
            if (prerequisite.capability === id) {
                problems.push(`${id}: prerequisite points at itself`);
            }
        }
    }

    if (problems.length) {
        throw new Error(`${problems.join('; ')} — a prerequisite must name a real, other capability`);
    }
    return `${links} linked, ${texts} free-text prerequisite(s)`;
});

/**
 * A declared counter-question must be answerable and worth asking.
 *
 * The assistant asks "wo willst du das ändern?" for a phrasing the catalog
 * cannot pin to one place. That is only honest when the places are real, differ,
 * and each one can actually complete the answer:
 *
 * - an option names a capability that exists, has a page, and has guide steps —
 *   otherwise picking it lands on "keine Schritte hinterlegt";
 * - two options are on *different* pages, else the question has one answer and
 *   asking is a detour;
 * - the phrase has at least two content words — a bare noun ("Rotation") would
 *   hijack every question that mentions it;
 * - no capability claims the phrase as an alias. If one did, the catalog would
 *   say both "this is the answer" and "ask which one", and which of the two wins
 *   would depend on code order rather than on the data.
 */
check('ambiguity: every counter-question offers real, distinct places', async () => {
    const byId = new Map(catalog.capabilities.map((c) => [c.id, c]));
    const norm = (text) => text
        .toLowerCase()
        .replace(/[äöüßéèá]/g, (ch) => ({ 'ä': 'a', 'ö': 'o', 'ü': 'u', 'ß': 'ss', 'é': 'e', 'è': 'e', 'á': 'a' }[ch] ?? ch))
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
    const contentWords = (text) => norm(text).split(' ').filter((w) => w.length >= 3);

    const problems = [];
    let asked = 0;

    for (const ambiguity of ambiguities) {
        const label = ambiguity.phrases[0] ?? '(ohne Phrase)';

        for (const phrase of ambiguity.phrases ?? []) {
            asked += 1;
            if (contentWords(phrase).length < 2) {
                problems.push(`${label}: phrase "${phrase}" is a single word`);
            }
            const claimed = catalog.capabilities.find((c) => (c.aliases ?? []).some((a) => norm(a) === norm(phrase)));
            if (claimed) {
                problems.push(`"${phrase}" is an alias of ${claimed.id} as well as a declared ambiguity`);
            }
        }

        if (!ambiguity.question?.trim()) problems.push(`${label}: no counter-question text`);

        const options = ambiguity.options ?? [];
        if (options.length < 2) problems.push(`${label}: fewer than two options`);

        const seen = new Set();
        for (const option of options) {
            const capability = byId.get(option.capability);
            if (!capability) {
                problems.push(`${label}: option "${option.capability}" is no capability`);
                continue;
            }
            if (seen.has(option.capability)) problems.push(`${label}: ${option.capability} offered twice`);
            seen.add(option.capability);
            if (!capability.ui) problems.push(`${label}: ${option.capability} has no page to offer`);
            if ((guide[option.capability]?.steps ?? []).length === 0) {
                problems.push(`${label}: ${option.capability} has no steps, so picking it answers nothing`);
            }
            if (!option.hint?.trim()) problems.push(`${label}: ${option.capability} has no hint to choose by`);
        }

        const pages = new Set(
            options.map((option) => byId.get(option.capability)?.ui).filter(Boolean),
        );
        if (options.length >= 2 && pages.size < 2) {
            problems.push(`${label}: all options are on the same page (${[...pages].join(', ')})`);
        }
    }

    if (problems.length) {
        throw new Error(`${problems.join('; ')} — a counter-question must offer real, different places`);
    }
    return `${ambiguities.length} phrasing(s), ${asked} phrase(s), all options answerable`;
});

/**
 * A step that opens something must say what opens it.
 *
 * "Öffne den Mitarbeiter" was wrong twice over: the card is not clickable, and
 * the answer left the user on a list with no next step. Every entry that starts
 * in the employee dialog now names the pencil instead. The rule is cheap to
 * check and impossible to satisfy by guessing: a step beginning with "Öffne"
 * must name a page in **bold**, a control in a `{{…}}` marker, or a quoted
 * label. Anything else is an instruction to "open" a thing that has no opener.
 */
check('guide: a step that opens something says what opens it', () => {
    const NAMES_SOMETHING = /\*\*[^*]+\*\*|\{\{\s*(button|tab|menu|icon)\s*:|„[^“”]{2,}/;
    const offenders = [];

    for (const [id, entry] of Object.entries(guide)) {
        for (const step of entry.steps) {
            if (!/^Öffne\s/i.test(step)) continue;
            if (NAMES_SOMETHING.test(step)) continue;
            offenders.push(`${id}: "${step}"`);
        }
    }

    if (offenders.length) {
        throw new Error(
            `${offenders.join('; ')} — a step that says "Öffne" must name the page in **bold**, `
            + 'a {{button:…}}/{{tab:…}}/{{menu:…}}/{{icon:…}} control, or quote the label '
            + 'that opens it',
        );
    }
    return 'every opening step names its opener';
});

/**
 * A guide step that names a control must name the one that is on screen.
 *
 * The first version of the guide said „Klicke auf Hinzufügen“ for a button that
 * reads „Teammitglied hinzufügen“, and „Öffne Urlaub“ for a menu entry called
 * „Abwesenheiten“. Neither was checkable, so neither was caught. This gate
 * checks the label occurs in the frontend source and the icon is a real
 * lucide-react export; a renamed button then breaks the build instead of
 * shipping a wrong instruction.
 */
check('ui: every control named in a guide step exists on screen', () => {
    const marker = /\{\{\s*(button|tab|menu|icon)\s*:\s*([^}]+?)\s*\}\}/g;
    const missing = [];
    let cited = 0;

    for (const [id, entry] of Object.entries(guide)) {
        for (const step of entry.steps) {
            for (const m of step.matchAll(marker)) {
                cited += 1;
                const kind = m[1];
                const value = m[2].trim();

                if (kind === 'icon') {
                    if (!icons.has(value)) {
                        missing.push(`${id}: icon ${value} is not a lucide-react export`);
                        continue;
                    }
                    const renderers = iconUsages.get(value);
                    if (!renderers || renderers.length === 0) {
                        missing.push(`${id}: icon ${value} is never rendered under src/ outside the assistant`);
                        continue;
                    }
                    // The widget draws the icon from a hand-maintained map, so a
                    // valid lucide name it does not import renders a red "?"
                    // instead of the symbol the user must look for.
                    if (!renderable.has(value)) {
                        missing.push(
                            `${id}: icon ${value} is not in ICON_MAP in `
                            + 'src/components/assistant/AssistantWidget.tsx, so the chip cannot draw it',
                        );
                        continue;
                    }
                    // Existence is not enough: several lucide glyphs look alike
                    // and are all used somewhere, so a wrong-but-valid name
                    // passes every check above. What does discriminate is
                    // co-location — the step quotes the dialog or heading the
                    // icon leads to, and that string sits in the component that
                    // renders the icon. Citing `Settings2` for a button that
                    // renders `<Settings />` fails here, because the quoted
                    // dialog title is not in the files that render Settings2.
                    const phrases = quotedPhrases(step);
                    if (phrases.length === 0) {
                        missing.push(
                            `${id}: icon ${value} is cited without quoting the dialog or `
                            + 'heading it leads to, so the symbol cannot be verified',
                        );
                        continue;
                    }
                    if (!renderers.some((src) => phrases.some((p) => src.includes(p)))) {
                        missing.push(
                            `${id}: icon ${value} is not rendered by any component that contains `
                            + `"${phrases[0]}", so it is probably not the symbol on that screen`,
                        );
                    }
                    continue;
                }

                // A button must be the text of a real `<Button>`, not merely a
                // string that exists somewhere — "Hinzufügen" is a SelectItem.
                if (kind === 'button' && !uiLabels.byElement.button.has(value)) {
                    missing.push(`${id}: "${value}" is the text of no <Button> under src/`);
                    continue;
                }
                if (kind === 'tab' && !uiLabels.byElement.tab.has(value)) {
                    missing.push(`${id}: "${value}" is the text of no <TabsTrigger> under src/`);
                    continue;
                }
                // Menu labels are usually a `label` prop rendered inside the
                // trigger, so they cannot be matched by element text.
                if (kind === 'menu' && !(uiLabels.literals.has(value) || uiLabels.textNodes.has(value))) {
                    missing.push(`${id}: "${value}" appears in no .tsx/.ts under src/`);
                }
            }
        }
    }

    if (missing.length) {
        throw new Error(
            `${missing.join('; ')} — a control the guide names must be the text on screen`,
        );
    }
    return `${cited} control(s) verified against the frontend`;
});

/**
 * A label the guide quotes must exist somewhere in the frontend.
 *
 * ``Wähle „Vertraute Geräte“`` read as a menu item; it is a `<Button>` inside
 * the settings dialog, which the guide never mentioned. A reader following that
 * instruction opens the account menu and finds nothing. Spelling the label
 * against the source catches the mistyped and the invented ones; the element a
 * label belongs to is what the `{{…}}` markers are for, so a step that names a
 * real control should cite it rather than quote it.
 *
 * Four quotes are assembled at runtime and therefore have no literal to find.
 * They are listed rather than silently allowed, so adding a fifth is a decision
 * someone has to make: `{cond ? 'A' : 'B'}`, `${name} senden`, `${n} Tag(e)`
 * and `${date}: …?` cannot be quoted from source by construction.
 */
const RUNTIME_ASSEMBLED_QUOTES = new Set([
    'certificate.expiring: Läuft in 30 Tagen ab',
    'schedule.email_roster: Dienste senden',
    'vacation.carry_over: N Tag(e) übertragen',
    'vacation.remove_shift_day: Schichturlaub-Markierung entfernen?',
]);

check('guide: every quoted label occurs in the frontend', () => {
    const sources = [];
    const walk = (dir) => {
        for (const entry of fs.readdirSync(path.join(repoRoot, dir), { withFileTypes: true })) {
            const rel = path.join(dir, entry.name);
            if (entry.isDirectory()) walk(rel);
            else if (/\.(tsx|ts)$/.test(entry.name)) sources.push(fs.readFileSync(path.join(repoRoot, rel), 'utf8'));
        }
    };
    walk('src');
    const haystack = sources.join('\n');

    const missing = [];
    let checked = 0;
    for (const [id, entry] of Object.entries(guide)) {
        for (const step of entry.steps) {
            for (const m of step.matchAll(/„([^“”]{2,60})["“”]/g)) {
                const phrase = m[1].trim();
                if (RUNTIME_ASSEMBLED_QUOTES.has(`${id}: ${phrase}`)) continue;
                checked += 1;
                // A quote may describe an assembled label with its variable
                // part spelled out, so compare the literal segments only.
                const segments = phrase.split(/<[^>]+>|…/).map((part) => part.trim()).filter((part) => part.length >= 3);
                if (segments.length === 0) continue;
                if (!segments.every((segment) => haystack.includes(segment))) {
                    missing.push(`${id}: „${phrase}“`);
                }
            }
        }
    }

    if (missing.length) {
        throw new Error(
            `${missing.join('; ')} — a quoted label must be text the frontend can show. `
            + 'If it is assembled at runtime, add it to RUNTIME_ASSEMBLED_QUOTES with a reason',
        );
    }
    return `${checked} quoted label(s) found in src/`;
});

/**
 * A name in `**…**` is a claim about the screen.
 *
 * The guide bold-marks a page or a section — rule 4 in `guide.ts`: "`**…**`
 * marks a page or section name. It is emphasis, not a control." So `**Team**`
 * must be what the sidebar calls the page, and `**Zertifikate**` must be text
 * a heading actually renders. A reader reported "es gibt keinen Bereich
 * Zertifikate" for a step that bolded a name reachable only from another
 * dialog; the wording looked like a place on the page it was not on.
 *
 * Three outcomes, each with a different fix:
 *
 * - a page label — correct by definition, including the `*` the review sheet
 *   appends to a renameable section name;
 * - a heading found in `src/` — a real section, wherever it sits;
 * - neither — and then a `TabsTrigger` with that text means the name is a
 *   control on some page, so the step must cite `{{tab:…}}` instead of writing
 *   it in bold. That is how the "Bereich Zertifikate" mix-up happened: the
 *   word was bolded as if it were a place, and the reader looked for it on the
 *   page they were already on.
 *
 * A name that is both a heading and a tab label is accepted as a heading: this
 * gate cannot know which page the step is on, and "Zertifikate" is a section in
 * the employee dialog and a tab elsewhere. Rejecting those would fail honest
 * steps.
 */
check('guide: every bold section name is a page, a tab or a heading', async () => {
    const headings = await declaredHeadings();
    const labels = pageLabelReader();
    const pageNames = new Set(
        [...pages].map((key) => labels(key)).filter(Boolean).map((name) => name.replace(/\*$/, '')),
    );

    const problems = [];
    let checked = 0;

    for (const [id, entry] of Object.entries(guide)) {
        for (const step of entry.steps) {
            for (const m of step.matchAll(/\*\*([^*]{2,60})\*\*/g)) {
                const name = m[1].trim();
                checked += 1;

                if (pageNames.has(name) || headings.has(name)) continue;

                problems.push(uiLabels.byElement.tab.has(name)
                    ? `${id}: "${name}" is a tab label and no heading — cite {{tab:${name}}}`
                    : `${id}: "**${name}**" is no page, tab or heading in src/`);
            }
        }
    }

    if (problems.length) {
        throw new Error(
            `${problems.join('; ')} — a bold name must be a page label, text a heading renders, `
            + 'or a {{tab:…}} citation when it is a control',
        );
    }
    return `${checked} bold name(s) verified`;
});

check('status: verified capabilities have a verifiedAt commit', () => {
    const bad = catalog.capabilities.filter((c) => c.status === 'verified' && !c.verifiedAt);
    if (bad.length) throw new Error(`verified without verifiedAt: ${bad.map((c) => c.id).join(', ')}`);
    return `${catalog.capabilities.filter((c) => c.status === 'verified').length} verified`;
});

check('status: verified capabilities list every modelled rule as tested', () => {
    const bad = [];
    for (const c of catalog.capabilities) {
        if (c.status !== 'verified') continue;
        const modelled = c.preconditions
            .filter((p) => p.kind === 'validation')
            .map((p) => p.ruleId);
        const tested = new Set(c.verifiedRules ?? []);
        const untested = modelled.filter((r) => !tested.has(r));
        if (untested.length) bad.push(`${c.id}: ${untested.join(', ')}`);
    }
    if (bad.length) throw new Error(`verified but not exercised by a test: ${bad.join('; ')}`);
    return 'all verified capabilities declare their tested rules';
});

/**
 * Mechanism 4 from ADR-0003: a verified capability expires when the code it
 * describes moves.
 *
 * The surface is per capability, not global. A capability's dependencies are
 * the rule registry (only if it cites rules), the placement primitives and
 * validator it reads through, and the route file(s) that declare its own
 * endpoints. A global `server/routes` watch would expire `shift.assign`
 * whenever an unrelated router was touched, which is a false alarm that
 * trains people to ignore the gate. Test files stay outside the surface, so
 * adding coverage never expires anything.
 */
check('status: verified capabilities have not outlived their sources', () => {
    const ruleSurface = [
        'src/components/validation/rules',
        'src/components/validation/placement',
        'src/components/validation/ShiftValidation.tsx',
        'server/utils/permissions.ts',
    ];

    const verified = catalog.capabilities.filter((c) => c.status === 'verified');
    const expired = [];
    for (const c of verified) {
        const sha = c.verifiedAt;
        if (!sha) continue;
        const probe = spawnSync('git', ['cat-file', '-e', `${sha}^{commit}`], {
            cwd: repoRoot, encoding: 'utf8',
        });
        if (probe.status !== 0) {
            // Shallow clone or a rewritten branch: cannot prove staleness.
            continue;
        }

        const citesRules = c.preconditions.some((p) => p.kind === 'validation')
            || (c.unmodelledRules ?? []).length > 0;
        const routeFiles = [...new Set(
            c.endpoints.map((e) => routes.get(e)).filter(Boolean),
        )];

        const sources = [...(citesRules ? ruleSurface : []), ...routeFiles];
        if (sources.length === 0) continue;

        const diff = spawnSync(
            'git',
            ['diff', '--name-only', `${sha}..HEAD`, '--', ...sources],
            { cwd: repoRoot, encoding: 'utf8' },
        );
        const committed = (diff.stdout || '').trim().split('\n').filter(Boolean);

        // Uncommitted edits count too. A local change to a rule makes the
        // committed claim stale just as much as a merged one, and catching it
        // here is the difference between a gate and a CI-only formality.
        const dirty = spawnSync(
            'git',
            ['status', '--porcelain', '--', ...sources],
            { cwd: repoRoot, encoding: 'utf8' },
        );
        const uncommitted = (dirty.stdout || '').trim().split('\n').filter(Boolean);

        const changed = [...new Set([...committed, ...uncommitted])];
        if (changed.length) expired.push(`${c.id} (${changed.length} source file(s) changed since ${sha})`);
    }
    if (expired.length) {
        throw new Error(`expired, re-verify or drop to draft: ${expired.join('; ')}`);
    }
    return `${verified.length} verified entr${verified.length === 1 ? 'y' : 'ies'} in date`;
});

/* ── Route coverage against the checked-in baseline ──────────────────────── */

const claimed = new Map();
for (const c of catalog.capabilities) {
    for (const e of c.endpoints) claimed.set(e, c.id);
}
const unclaimed = new Set([...routes.keys()].filter((r) => !claimed.has(r)));

const baselinePath = path.join(repoRoot, 'server', 'catalog', 'unclaimed-baseline.json');
const baseline = fs.existsSync(baselinePath)
    ? new Set(JSON.parse(fs.readFileSync(baselinePath, 'utf8')).unclaimed)
    : new Set();

check('route: no newly unclaimed route appeared', () => {
    const added = [...unclaimed].filter((r) => !baseline.has(r)).sort();
    if (added.length) {
        throw new Error(
            `${added.length} route(s) are claimed by no capability and are not in the baseline: `
            + `${added.slice(0, 6).join(', ')}${added.length > 6 ? ', …' : ''}. `
            + 'Claim them, or record them with npm run catalog:baseline.',
        );
    }
    return `${unclaimed.size} unclaimed, all in the baseline`;
});

check('route: the baseline only ratchets down', () => {
    const covered = [...baseline].filter((r) => !unclaimed.has(r));
    if (covered.length) {
        throw new Error(
            `${covered.length} baseline entr${covered.length === 1 ? 'y is' : 'ies are'} now claimed `
            + `or gone — remove with npm run catalog:baseline:prune: ${covered.slice(0, 6).join(', ')}`,
        );
    }
    return `${baseline.size} baseline entries still unclaimed`;
});

/* ── Report ──────────────────────────────────────────────────────────────── */

// A gate that had to parse the frontend is still running at this point; the
// report and the exit code must wait for it, or an async failure would print a
// green run and exit 0.
await Promise.all(pending);

// `--json` emits the same checks as machine-readable output for
// `catalog:diagnose` and CI. Nothing else changes: identical facts, identical
// detail strings, only the rendering differs, so the two views can never drift.
if (process.argv.includes('--json')) {
    console.log(JSON.stringify({ ok: failures.length === 0, checks }, null, 2));
} else {
    for (const c of checks) {
        console.log(`${c.ok ? 'ok  ' : 'FAIL'}  ${c.name}\n        ${c.detail}`);
    }

    if (failures.length) {
        console.error(`\n${failures.length} check(s) failed.`);
    } else {
        console.log('\nAll catalog checks passed.');
    }
}

process.exit(failures.length ? 1 : 0);
