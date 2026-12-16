#!/usr/bin/env node
/**
 * Generates the catalog artifacts from `server/catalog/capabilities.ts`.
 *
 *   node scripts/catalog-generate.mjs          write the artifacts
 *   node scripts/catalog-check.mjs             verify the committed artifacts
 *
 * Node 24 imports TypeScript directly, so no build step is needed. Everything
 * this writes is derived; see ADR-0002 and ADR-0003.
 */

import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const repoRoot = path.resolve(here, '..');
export const catalogDir = path.join(repoRoot, 'server', 'catalog');
export const generatedDir = path.join(catalogDir, 'generated');
export const generatedBaselinePath = path.join(catalogDir, 'unclaimed-baseline.json');

export function readText(relative) {
    return fs.readFileSync(path.join(repoRoot, relative), 'utf8');
}

/**
 * Declared routes, as `${METHOD} ${path}` → the source file that declares it.
 *
 * Routers are wired as `import xRouter from './routes/x.js'` plus
 * `app.use('/api/x', xRouter)`, so the mapping var -> file -> prefix is built
 * from those two statements in `server/index.ts`.
 */
export function declaredRoutes() {
    const indexSource = readText('server/index.ts');

    const fileByVar = {};
    for (const m of indexSource.matchAll(/import\s+(\w+)\s+from\s+'\.\/routes\/([\w-]+)\.js'/g)) {
        fileByVar[m[1]] = m[2];
    }

    const prefixByFile = {};
    for (const m of indexSource.matchAll(/app\.use\('(\/api\/[\w-]+)',\s*(\w+)\)/g)) {
        const file = fileByVar[m[2]];
        if (file) prefixByFile[file] = m[1];
    }

    const routes = new Map();
    const routeDir = path.join(repoRoot, 'server/routes');
    for (const file of fs.readdirSync(routeDir)) {
        if (!file.endsWith('.ts')) continue;
        const prefix = prefixByFile[file.replace(/\.ts$/, '')];
        if (!prefix) continue;
        const source = readText(`server/routes/${file}`);
        for (const m of source.matchAll(/router\.(get|post|put|patch|delete)\(\s*'([^']+)'/g)) {
            const sub = m[2].startsWith('/') ? m[2] : `/${m[2]}`;
            routes.set(`${m[1].toUpperCase()} ${prefix}${sub === '/' ? '' : sub}`, `server/routes/${file}`);
        }
    }
    return routes;
}

export async function loadCatalog() {
    const modulePath = path.join(catalogDir, 'capabilities.ts');
    const mod = await import(`${pathToFileURL(modulePath).href}?v=${Date.now()}`);
    return { version: mod.catalogVersion, capabilities: mod.capabilities };
}

/**
 * The JSON Schema for the catalog, derived from the zod validator that
 * `catalog:check` enforces, so the published schema cannot disagree with the
 * enforced one (ADR-0005).
 */
export async function loadJsonSchema() {
    const modulePath = path.join(catalogDir, 'schema.ts');
    const mod = await import(`${pathToFileURL(modulePath).href}?v=${Date.now()}`);
    return mod.catalogJsonSchema();
}

/** The zod validator the published schema is derived from. */
export async function loadValidator() {
    const modulePath = path.join(catalogDir, 'schema.ts');
    const mod = await import(`${pathToFileURL(modulePath).href}?v=${Date.now()}`);
    return mod.CATALOG_SCHEMA;
}

/**
 * The UI instructions, keyed by capability id (ADR-0006).
 */
export async function loadGuide() {
    const modulePath = path.join(catalogDir, 'guide.ts');
    const mod = await import(`${pathToFileURL(modulePath).href}?v=${Date.now()}`);
    return mod.guide;
}

/**
 * Phrasings that name a thing this app has several places for, so the assistant
 * asks which one instead of picking (`server/assistant/answer.ts`).
 */
export async function loadAmbiguities() {
    const modulePath = path.join(catalogDir, 'ambiguities.ts');
    const mod = await import(`${pathToFileURL(modulePath).href}?v=${Date.now()}`);
    return mod.ambiguities;
}

/**
 * Who may find and use a capability, and the German sentence that says so
 * (`server/catalog/audience.ts`). The permission labels come from the frontend
 * so the answer and the settings screen use the same words.
 */
export async function loadAudience() {
    const modulePath = path.join(catalogDir, 'audience.ts');
    const mod = await import(`${pathToFileURL(modulePath).href}?v=${Date.now()}`);
    const labelOf = permissionLabelReader();

    return {
        audienceOf: (capability) => mod.audienceOf(capability, labelOf),
        declaredIds: mod.declaredAudienceIds,
    };
}

/**
 * Page keys declared in `src/pages.config.ts`, i.e. the routes a UI anchor may
 * name. Read as text for the same reason the routers are: the frontend is a
 * separate compilation unit (ADR-0001).
 */
export function declaredPages() {
    const source = readText('src/pages.config.ts');
    const pages = new Set();
    for (const m of source.matchAll(/^\s+"(\w+)":\s+\w+,$/gm)) pages.add(m[1]);
    return pages;
}

/**
 * Every string the UI can actually show, split by where it comes from.
 *
 * The guide cites control labels, and a cited label that appears nowhere in the
 * frontend is a wrong instruction. Splitting by element matters: "Hinzufügen"
 * exists in the app — as a `SelectItem`, as a `div` heading, and as a button on
 * a *different* page — so a flat set of strings would accept it for a button that
 * actually reads "Teammitglied hinzufügen".
 *
 * Element-scoped labels are read from the TypeScript AST. Three earlier text
 * approaches failed on real markup and are worth not repeating: `onClick={() =>
 * …}` puts a `>` inside an attribute, a German `'` is indistinguishable from a
 * string delimiter to a scanner that does not know the grammar, and a regex over
 * `{…}` left a stray `)` behind when an element had several children. The parser
 * is already a devDependency and makes the two citeable elements exact.
 *
 * Two limits remain, both deliberate:
 *
 * - A label assembled at runtime (`{cond ? 'A' : 'B'}`, `{name} senden`) is
 *   invisible here. That is correct: the guide must not cite what cannot be
 *   verified, so those steps describe the control instead.
 * - A cited label is verified to exist as that element *somewhere*, not on the
 *   capability's page. The browser specs from `catalog:e2e` cover that half.
 */
export async function declaredUiLabels() {
    const byElement = { button: new Set(), tab: new Set() };
    const textNodes = new Set();
    const literals = new Set();
    const files = [];
    const walk = (dir) => {
        for (const entry of fs.readdirSync(path.join(repoRoot, dir), { withFileTypes: true })) {
            const rel = path.join(dir, entry.name);
            if (entry.isDirectory()) walk(rel);
            else if (/\.(tsx|ts)$/.test(entry.name) && rel.startsWith(`src${path.sep}`)) files.push(rel);
        }
    };
    walk('src');

    // The set of strings a user can read anywhere. Used for `menu` citations,
    // which are usually a `label` prop rendered inside a trigger.
    for (const file of files) {
        const source = readText(file);

        for (const m of source.matchAll(/>([^<>{}]+)</g)) {
            const text = m[1].replace(/\s+/g, ' ').trim();
            if (text) textNodes.add(text);
        }
        for (const m of source.matchAll(/(?:aria-label|title|placeholder|alt)="([^"]+)"/g)) {
            literals.add(m[1]);
        }
        for (const m of source.matchAll(/'([^'\\]{2,60})'/g)) literals.add(m[1]);
        for (const m of source.matchAll(/"([^"\\]{2,60})"/g)) literals.add(m[1]);
    }

    // Element-scoped labels come from the AST, not from text.
    //
    // Two regex attempts and one hand-written scanner all failed on real markup:
    // `onClick={() => …}` puts a `>` inside an attribute, and a `'` inside German
    // copy is indistinguishable from a string delimiter to a scanner that does
    // not know the grammar. The parser does, it is already a devDependency, and
    // it makes the label set exact for the two elements the guide may cite.
    const ts = await import('typescript');
    const TARGETS = { Button: 'button', TabsTrigger: 'tab' };

    for (const file of files) {
        if (!file.endsWith('.tsx')) continue;
        const sourceFile = ts.createSourceFile(
            file, readText(file), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX,
        );

        const visit = (node) => {
            if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement?.(node)) {
                const opening = ts.isJsxElement(node) ? node.openingElement : node;
                const tagName = opening.tagName.getText(sourceFile);
                const target = TARGETS[tagName];

                if (target) {
                    // Collect literal text from the element and its children,
                    // but never from a `{…}` expression: a label assembled at
                    // runtime cannot be verified, so the guide must not cite it.
                    // Recursion is needed because most buttons put their label
                    // in a `<span>` next to an icon, not directly in the button.
                    const collectText = (current) => {
                        let text = '';
                        for (const child of current.children ?? []) {
                            if (ts.isJsxText(child)) {
                                text += ` ${child.getText(sourceFile)}`;
                            } else if (ts.isJsxElement(child) || ts.isJsxFragment?.(child)) {
                                text += ` ${collectText(child)}`;
                            }
                            // JsxExpression and JsxSelfClosingElement contribute
                            // nothing: both are runtime values.
                        }
                        return text;
                    };

                    const text = collectText(node).replace(/\s+/g, ' ').trim();
                    if (text) byElement[target].add(text);
                }
            }

            ts.forEachChild(node, visit);
        };

        visit(sourceFile);
    }

    return { byElement, textNodes, literals };
}

/**
 * Section names the guide may put in `**…**`.
 *
 * A guide step says "scrolle zu **Zertifikate**", and that is a claim about the
 * screen: a heading with that text is there. The first version of the guide
 * claimed a "Bereich Zertifikate" on the Team page, which nothing renders — the
 * word exists, but in the employee dialog, behind the pencil.
 *
 * Two kinds of heading are collected, because this codebase uses both: semantic
 * ones (`DialogTitle`, `CardTitle`, `h1`–`h4`) and visual ones — a `div` with
 * `font-semibold`/`uppercase`/`tracking-*` and a short text, which is how the
 * "Zertifikate" label above a list is built. Collecting only semantic headings
 * would reject a name that is genuinely on screen.
 *
 * Runtime-assembled text is excluded for the same reason as elsewhere: a name
 * a `{…}` expression produces cannot be verified, so the guide must not bold it.
 */
export async function declaredHeadings() {
    const ts = await import('typescript');
    const headings = new Set();
    const SEMANTIC = new Set([
        'h1', 'h2', 'h3', 'h4', 'DialogTitle', 'AlertDialogTitle', 'CardTitle',
    ]);
    /**
     * Classes that make a plain element read as a heading.
     *
     * Most section labels in this app are not `<h2>` — they are a `div` with
     * `font-semibold uppercase tracking-wider`, or a `<Label className="text-base">`
     * above a bordered box. Treating only semantic headings as headings would
     * reject names that are genuinely on screen.
     */
    const VISUAL_CLASS = /font-(?:semibold|bold)|uppercase|tracking-(?:wide|wider)|text-(?:base|lg|xl|2xl|3xl)/;
    /** Elements that are controls, never headings, whatever their classes say. */
    const NEVER_HEADING = new Set(['Button', 'TabsTrigger', 'button', 'Input', 'Badge']);

    const files = [];
    const walk = (dir) => {
        for (const entry of fs.readdirSync(path.join(repoRoot, dir), { withFileTypes: true })) {
            const rel = path.join(dir, entry.name);
            if (entry.isDirectory()) walk(rel);
            else if (/\.tsx$/.test(entry.name)) files.push(rel);
        }
    };
    walk('src');

    for (const file of files) {
        // The assistant renders the guide itself; its steps would otherwise
        // satisfy the gate for every name they invent.
        if (file.startsWith(path.join('src', 'components', 'assistant'))) continue;

        const sourceFile = ts.createSourceFile(
            file, readText(file), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX,
        );

        const collectText = (current) => {
            let text = '';
            for (const child of current.children ?? []) {
                if (ts.isJsxText(child)) text += ` ${child.getText(sourceFile)}`;
                else if (ts.isJsxElement(child) || ts.isJsxFragment?.(child)) text += ` ${collectText(child)}`;
            }
            return text;
        };

        const visit = (node) => {
            if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement?.(node)) {
                const opening = ts.isJsxElement(node) ? node.openingElement : node;
                const tagName = opening.tagName.getText(sourceFile);
                const className = opening.attributes.properties
                    .filter((attr) => ts.isJsxAttribute(attr) && attr.name.getText(sourceFile) === 'className')
                    .map((attr) => {
                        const initializer = attr.initializer;
                        if (!initializer) return '';
                        // `className="…"` is a literal; `className={…}` is not,
                        // but the class list is usually still spelled out inside
                        // it as a string literal, so read the raw text.
                        return initializer.getText(sourceFile);
                    })
                    .join(' ');

                const isHeading = SEMANTIC.has(tagName)
                    || (VISUAL_CLASS.test(className) && !NEVER_HEADING.has(tagName));

                if (isHeading && ts.isJsxElement(node)) {
                    // Both the whole text and each literal segment: a dialog
                    // title with a live counter ("Konfliktauflösung {n} von {m}")
                    // reads as "Konfliktauflösung von" once the expressions are
                    // dropped, and the guide names the title, not the counter.
                    const whole = collectText(node).replace(/\s+/g, ' ').trim();
                    if (whole && whole.length <= 60) headings.add(whole);

                    const addSegments = (current) => {
                        for (const child of current.children ?? []) {
                            if (ts.isJsxText(child)) {
                                const text = child.getText(sourceFile).replace(/\s+/g, ' ').trim();
                                if (text.length >= 3 && text.length <= 60) headings.add(text);
                            } else if (ts.isJsxElement(child) || ts.isJsxFragment?.(child)) {
                                addSegments(child);
                            }
                        }
                    };
                    addSegments(node);
                }
            }

            ts.forEachChild(node, visit);
        };

        visit(sourceFile);
    }

    return headings;
}

/** Icon names lucide-react exports, read from its type declarations. */
export function declaredIcons() {
    const icons = new Set();
    const dir = path.join(repoRoot, 'node_modules', 'lucide-react', 'dist');
    if (!fs.existsSync(dir)) return icons;

    const dts = fs.readdirSync(dir).find((name) => name.endsWith('.d.ts'));
    if (!dts) return icons;

    const source = fs.readFileSync(path.join(dir, dts), 'utf8');
    for (const m of source.matchAll(/declare const (\w+):\s*LucideIcon/g)) icons.add(m[1]);
    for (const m of source.matchAll(/\b(\w+) as \w+/g)) icons.add(m[1]);
    return icons;
}

/**
 * Icon names the application itself renders, with the files that render them.
 *
 * `lucide-react` exports several near-identical glyphs — `Settings` and
 * `Settings2` are both gears, both valid exports, and both used somewhere in
 * this app. So neither "is a real export" nor "is used anywhere" can tell them
 * apart, and a guide step that picked the wrong one shipped a symbol the user
 * could not find.
 *
 * What does discriminate is co-location: a step that cites an icon usually also
 * names the dialog or heading it leads to, and that string lives in the same
 * component that renders the icon. `catalog:check` uses this map for exactly
 * that comparison.
 *
 * The assistant directory is excluded because its own icon map would otherwise
 * satisfy the check for every name in it, making the gate self-fulfilling.
 */
export function declaredIconUsages() {
    /** icon name -> raw source of every .tsx that renders it */
    const byIcon = new Map();
    const walk = (dir) => {
        for (const entry of fs.readdirSync(path.join(repoRoot, dir), { withFileTypes: true })) {
            const rel = path.join(dir, entry.name);
            if (entry.isDirectory()) {
                if (rel !== path.join('src', 'components', 'assistant')) walk(rel);
            } else if (/\.tsx$/.test(entry.name)) {
                const source = readText(rel);
                for (const m of source.matchAll(/<([A-Z]\w*)[\s/>]/g)) {
                    const list = byIcon.get(m[1]) ?? [];
                    list.push(source);
                    byIcon.set(m[1], list);
                }
            }
        }
    };
    walk('src');
    return byIcon;
}

/**
 * Icon names the assistant widget can actually draw.
 *
 * The widget imports a fixed set rather than resolving lucide dynamically, so a
 * guide may cite a real lucide export that the widget does not import. That chip
 * would render as a red "?" — visibly broken but easy to miss in review, which
 * is exactly why it belongs in the gate.
 */
export function renderableIcons() {
    const source = readText('src/components/assistant/AssistantWidget.tsx');
    const block = source.match(/const ICON_MAP[^=]*=\s*\{([\s\S]*?)\}/)?.[1];
    if (!block) return new Set();

    // One entry per line: `Plus,` or `Trash2: MousePointerClick,`.
    const names = new Set();
    for (const line of block.split('\n')) {
        const entry = line.trim().replace(/,$/, '');
        if (!entry || entry.startsWith('//')) continue;
        const key = entry.split(':')[0].trim();
        if (/^[A-Z]\w*$/.test(key)) names.add(key);
    }
    return names;
}

/** The full artifact: everything the catalog knows. */
export function toCatalogJson({ version, capabilities }) {
    return {
        catalogVersion: version,
        capabilities: capabilities.map((c) => ({
            id: c.id,
            summary: c.summary,
            aliases: c.aliases,
            module: c.module,
            status: c.status,
            verifiedAt: c.verifiedAt ?? null,
            verifiedRules: c.verifiedRules ?? [],
            tenantScope: c.tenantScope,
            requiredPermission: c.requiredPermission ?? null,
            ui: c.ui ?? null,
            params: c.params,
            preconditions: c.preconditions,
            effects: c.effects,
            endpoints: c.endpoints,
            dispatch: c.dispatch ?? null,
            unmodelledRules: c.unmodelledRules ?? [],
        })),
    };
}

/**
 * Projection for the target-flow generator (Ticketsystem).
 *
 * Drops severities and effects — the flow generator asks "which capability
 * replaces this manual step", not "may this step be taken". Keeps `status` so
 * a gap cannot be presented as a feature, and `aliases` because matching the
 * as-is flow is its whole job.
 */
export function toFlowProjection({ version, capabilities }) {
    return {
        catalogVersion: version,
        capabilities: capabilities.map((c) => ({
            id: c.id,
            label: c.aliases[0] ?? c.summary,
            aliases: c.aliases,
            module: c.module,
            status: c.status,
            tenantScope: c.tenantScope,
            summary: c.summary,
        })),
    };
}

/** Projection for the ticket-analysis agent: existence and integration. */
export function toIndexProjection({ version, capabilities }) {
    return {
        catalogVersion: version,
        capabilities: capabilities.map((c) => ({
            id: c.id,
            summary: c.summary,
            aliases: c.aliases,
            module: c.module,
            status: c.status,
            endpoints: c.endpoints,
            requiredPermission: c.requiredPermission ?? null,
        })),
    };
}

/**
 * Projection for the in-app chatbot (ADR-0003, ADR-0006): "where do I find
 * this function, and how do I get there?".
 *
 * Carries no preconditions, effects or endpoints — the chatbot answers a
 * navigation question, it does not decide availability. The steps come from the
 * separately authored guide, joined by capability id.
 */
/**
 * Resolves a guide prerequisite into what the widget renders.
 *
 * `preconditions` are deliberately absent from this projection — the chatbot
 * answers "where do I find this", not "may I do this" (ADR-0003). A
 * `prerequisite` is the opposite kind of statement: setup a first-time user is
 * missing, which is exactly the context a navigation answer needs. Keeping them
 * in separate fields is what stops one from being mistaken for the other.
 *
 * The label comes from the target capability, so a renamed function cannot
 * leave a prerequisite behind under its old name. `capabilityId` is emitted only
 * for a real link, which lets the UI offer "ask about that next" and lets
 * `catalog:check` verify the reference.
 */
function resolvePrerequisites(entry, byId) {
    const list = entry?.prerequisites ?? [];
    return list.map((prerequisite) => {
        if (!prerequisite.capability) {
            return { text: prerequisite.text ?? '', capabilityId: null };
        }
        const target = byId.get(prerequisite.capability);
        return {
            text: prerequisite.text ?? target?.aliases?.[0] ?? prerequisite.capability,
            capabilityId: prerequisite.capability,
        };
    });
}

export function toNavigatorProjection({ version, capabilities }, guide = {}, audienceOf = null) {
    const byId = new Map(capabilities.map((c) => [c.id, c]));
    // One reader, used for every entry — it parses `usePageLabel.ts` once.
    const pageLabel = pageLabelReader();

    return {
        catalogVersion: version,
        capabilities: capabilities.map((c) => ({
            id: c.id,
            label: c.aliases[0] ?? c.summary,
            aliases: c.aliases,
            // What the capability does, in English. The assistant's model reads
            // this: the aliases say how a user phrases a function, and a
            // question about a *rule* ("how long is a certificate valid?")
            // shares no wording with the function that sets it.
            summary: c.summary,
            module: c.module,
            ui: c.ui ?? null,
            // The page label as the sidebar shows it. The resolver needs it to
            // tell "Ansicht anpassen" on the Wochenplan from the same control
            // on Team: the control name is identical, the page distinguishes
            // them. Emitted per capability so the resolver does not have to
            // parse the frontend at runtime.
            // The trailing `*` marks a tenant-renameable section name on the
            // review sheet; it is documentation, not part of the label a reader
            // types. Stripped here so the resolver never matches on it.
            pageLabel: c.ui ? (pageLabel(c.ui) ?? '').replace(/\*$/, '') || null : null,
            status: c.status,
            // Who can reach this at all. An answer that walks a reader to a
            // control they cannot see is a wrong answer, and the reader cannot
            // tell which kind of wrong it is.
            audience: audienceOf ? audienceOf(c) : null,
            prerequisites: resolvePrerequisites(guide[c.id], byId),
            steps: guide[c.id]?.steps ?? [],
            note: guide[c.id]?.note ?? null,
        })),
    };
}

/** Markdown projection, for humans and for cheap LLM context. */
export function toMarkdown({ version, capabilities }) {
    const lines = [
        `# CuraFlow capability catalog (v${version})`,
        '',
        'Generated from `server/catalog/capabilities.ts`. Do not edit.',
        '',
    ];
    for (const c of capabilities) {
        lines.push(`## \`${c.id}\` — ${c.summary}`);
        lines.push('');
        lines.push(`- **Status:** ${c.status}`);
        lines.push(`- **Module:** ${c.module}`);
        if (c.ui) lines.push(`- **UI:** \`/${c.ui}\``);
        lines.push(`- **Tenant scope:** ${c.tenantScope}`);
        if (c.requiredPermission) lines.push(`- **Permission:** \`${c.requiredPermission}\``);
        lines.push(`- **Also called:** ${c.aliases.join(', ')}`);
        lines.push(`- **Params:** ${c.params.map((p) => `\`${p}\``).join(', ')}`);
        lines.push(`- **Endpoints:** ${c.endpoints.map((e) => `\`${e}\``).join(', ')}`);

        const structural = c.preconditions.filter((p) => p.kind === 'structural');
        const validation = c.preconditions.filter((p) => p.kind === 'validation');

        if (structural.length) {
            lines.push('');
            lines.push('**Requires (structural):**');
            for (const p of structural) lines.push(`- ${p.gloss}`);
        }
        if (validation.length) {
            lines.push('');
            lines.push('**Rules that must pass:**');
            for (const p of validation) {
                lines.push(`- ${p.gloss} — \`${p.ruleId}\` (${p.severity})`);
            }
        }
        if (c.unmodelledRules?.length) {
            lines.push('');
            lines.push(`**Also applies, not expressible as a predicate:** ${c.unmodelledRules.map((r) => `\`${r}\``).join(', ')}`);
        }
        lines.push('');
        lines.push(`**Effects:** ${c.effects.map((e) => `${e.op} ${e.fact}(${Object.values(e.args).join(', ')})`).join('; ')}`);
        lines.push('');
    }
    return lines.join('\n');
}

/* ── Review sheet ─────────────────────────────────────────────────────────
 * The generated artifacts are for machines and gates. This one is for a human
 * deciding whether each entry is *true about the app* — a question no gate can
 * answer, because it needs to know what a nurse would say and where a button
 * really sits. It is generated and gated like the others so that "reviewed"
 * cannot mean "reviewed an older version".
 */

/**
 * German page labels, read from the hook the sidebar uses.
 *
 * Duplicating that mapping here would recreate the drift this exercise is about,
 * so the same text is parsed. A page whose label cannot be read falls back to its
 * key — visibly wrong in review rather than silently plausible.
 */
/**
 * Page labels as the sidebar shows them, keyed by page key.
 *
 * Exported because the guide gate needs the same names: a bold `**Team**` is a
 * page, and a page label is legitimately bold even when no heading repeats it.
 */
export function pageLabelReader() {
    const source = readText('src/hooks/usePageLabel.ts');

    const fixed = {};
    const fixedBlock = source.match(/FIXED_LABELS[^=]*=\s*\{([\s\S]*?)\};/)?.[1] ?? '';
    for (const m of fixedBlock.matchAll(/(\w+):\s*'([^']+)'/g)) fixed[m[1]] = m[2];

    const sectioned = new Map();
    const sectionBlock = source.match(/SECTION_LABELS[^=]*=\s*\{([\s\S]*?)\n\};/)?.[1] ?? '';
    for (const m of sectionBlock.matchAll(/(\w+):\s*\{\s*section:\s*'([^']+)',\s*pageName:\s*'([^']+)'\s*\}/g)) {
        sectioned.set(m[1], { section: m[2], pageName: m[3] });
    }

    return (key) => {
        if (!key) return null;
        if (fixed[key]) return fixed[key];
        const entry = sectioned.get(key);
        return entry ? `${entry.pageName}*` : key;
    };
}

/**
 * German labels for the permission keys, read from `src/lib/permissions.ts`.
 *
 * Read rather than duplicated: the settings screen and the assistant's answer
 * must call a permission the same thing, and two literals in two compilation
 * units (ADR-0001) drift the moment one of them is reworded.
 */
export function permissionLabelReader() {
    const source = readText('src/lib/permissions.ts');
    const labels = {};
    // Both the admin permission map and the non-admin user-rights map carry
    // labels; the audience gate needs every key the server can enforce.
    for (const block of source.matchAll(/(?:USER_)?PERMISSION_LABELS[^=]*=\s*\{([\s\S]*?)\n\};/g)) {
        for (const m of block[1].matchAll(/(\w+):\s*'([^']*)'/g)) labels[m[1]] = m[2];
    }

    return (key) => labels[key] ?? null;
}

/** Flatten the step markers back into readable text. */
function readable(step) {
    return step
        .replace(/\{\{\s*button\s*:\s*([^}]+?)\s*\}\}/g, '[ Button „$1" ]')
        .replace(/\{\{\s*tab\s*:\s*([^}]+?)\s*\}\}/g, '[ Tab „$1" ]')
        .replace(/\{\{\s*menu\s*:\s*([^}]+?)\s*\}\}/g, '[ Menü „$1" ]')
        .replace(/\{\{\s*icon\s*:\s*([^}]+?)\s*\}\}/g, '[ Symbol $1 ]')
        .replace(/\*\*([^*]+)\*\*/g, '$1');
}

/**
 * The declared permission next to what the server actually enforces.
 *
 * These disagree in this codebase, and the reviewer needs to see it: everything
 * routed through `/api/db` declares a permission that nothing applies, because
 * the generic proxy has no guard. Printing only the declared value would make an
 * unenforced claim look like a fact.
 */
function permissionLine(capability, routePermissions) {
    const declared = capability?.requiredPermission;
    const endpoints = capability?.endpoints ?? [];
    const enforced = [...new Set(endpoints.map((e) => routePermissions.get(e) ?? null))];

    if (enforced.length === 1 && enforced[0] === declared) {
        return `\`${declared}\` — serverseitig geprüft`;
    }
    if (enforced.length === 1 && enforced[0] === null) {
        return declared
            ? `\`${declared}\` — **serverseitig nicht geprüft**`
            : '— nicht geprüft';
    }
    if (enforced.length === 1) {
        return `\`${declared ?? '—'}\` — **weicht ab: Server verlangt \`${enforced[0]}\`**`;
    }
    return `\`${declared ?? '—'}\` — mehrere Routen, unterschiedlich geprüft`;
}

/**
 * The permission a route really requires, or null when nothing enforces one.
 *
 * The catalog's `requiredPermission` states what the *UI* expects. Whether the
 * server enforces it is a different fact, and the two disagree in this codebase:
 * `/api/db` has no permission check at all, so every capability routed through
 * the generic proxy declares a permission that nothing applies. The review sheet
 * reports that rather than asserting the declared value is true.
 */
export function declaredRoutePermissions() {
    const indexSource = readText('server/index.ts');

    const fileByVar = {};
    for (const m of indexSource.matchAll(/import\s+(\w+)\s+from\s+'\.\/routes\/([\w-]+)\.js'/g)) {
        fileByVar[m[1]] = m[2];
    }
    const prefixByFile = {};
    for (const m of indexSource.matchAll(/app\.use\('(\/api\/[\w-]+)',\s*(\w+)\)/g)) {
        const file = fileByVar[m[2]];
        if (file) prefixByFile[file] = m[1];
    }

    const permissions = new Map();
    const routeDir = path.join(repoRoot, 'server/routes');
    for (const file of fs.readdirSync(routeDir)) {
        if (!file.endsWith('.ts')) continue;
        const prefix = prefixByFile[file.replace(/\.ts$/, '')];
        if (!prefix) continue;

        const source = readText(`server/routes/${file}`);
        // `router.use(requirePermission('x'))` applies to every route in the file.
        const routerWide = source.match(/router\.use\(\s*requirePermission\('([^']+)'\)/)?.[1] ?? null;

        for (const m of source.matchAll(/router\.(get|post|put|patch|delete)\(\s*'([^']+)'([^\n]*)/g)) {
            const sub = m[2].startsWith('/') ? m[2] : `/${m[2]}`;
            const key = `${m[1].toUpperCase()} ${prefix}${sub === '/' ? '' : sub}`;
            // A guard written on the route line wins over the router-wide one.
            const inline = m[3].match(/requirePermission\('([^']+)'\)/)?.[1] ?? routerWide;
            permissions.set(key, inline);
        }
    }
    return permissions;
}

/** The review sheet, as one markdown document. */
export function toReviewSheet({ version, capabilities }, guide = {}, audienceOf = null) {
    const navigator = toNavigatorProjection({ version, capabilities }, guide, audienceOf);
    const byId = new Map(capabilities.map((c) => [c.id, c]));
    const labels = pageLabelReader();
    const routePermissions = declaredRoutePermissions();
    const modules = [...new Set(navigator.capabilities.map((c) => c.module))];

    const out = [];
    let n = 0;

    out.push('# Katalog prüfen');
    out.push('');
    out.push('Generated by `npm run catalog:review`. Do not edit — a snapshot to read, not to change.');
    out.push('');
    out.push('Geprüft wird die Frage, die kein Gate beantworten kann: **ist der Eintrag wahr über die App?**');
    out.push('Die Schritte stehen so da, wie der Assistent sie zeigt. Die Seite heißt so, wie die Sidebar sie nennt.');
    out.push('');
    out.push(`**${navigator.capabilities.length} Einträge** in ${modules.length} Modulen.`);
    out.push('');
    out.push('| Geprüft | Nicht geprüft — hier hinsehen |');
    out.push('|---|---|');
    out.push('| `ruleId` existiert und Severity stimmt | ob die Regel auf *diese* Funktion zutrifft |');
    out.push('| Route ist deklariert | ob die Route das tut, was der Titel behauptet |');
    out.push('| Seite existiert | ob es die *richtige* Seite ist |');
    out.push('| Button-Label existiert im Quelltext | ob es der Button an der *richtigen Stelle* steht |');
    out.push('| Icon ist ein lucide-Export und wird gezeichnet | ob es das Symbol *dieses* Dialogs ist |');
    out.push('| — | **ob die Aliase der Sprache der Nutzer entsprechen** |');
    out.push('| — | ob Berechtigung und Mandantenbezug stimmen |');
    out.push('');
    out.push('Zusätzlich prüft `npm run catalog:e2e` im Browser, dass jedes zitierte Control');
    out.push('auf der genannten Seite **sichtbar** ist, und dass jede Seite rendert. Das');
    out.push('braucht die Docker-Testumgebung; ohne sie bleibt die Aussage auf den Quelltext');
    out.push('beschränkt.');
    out.push('');
    out.push('`*` = Abschnittsname ist pro Mandant umbenennbar; hier steht der Standard.');
    out.push('');
    out.push('---');
    out.push('');

    for (const moduleName of modules) {
        const inModule = navigator.capabilities.filter((c) => c.module === moduleName);
        out.push(`## Modul \`${moduleName}\` (${inModule.length})`);
        out.push('');

        for (const cap of inModule) {
            n += 1;
            const full = byId.get(cap.id);
            const page = labels(cap.ui);

            out.push(`### ${n}. ${cap.label}`);
            out.push('');
            out.push(`\`${cap.id}\` · Status **${cap.status}** · Mandant \`${full?.tenantScope ?? '?'}\``);
            out.push('');
            out.push(page ? `**Seite:** ${page} (\`${cap.ui}\`)  ` : '**Seite:** keine  ');
            out.push(`**Berechtigung:** ${permissionLine(full, routePermissions)}`);
            // The server-side check above and the sentence the reader sees are
            // two different statements: a route can be open while the button is
            // hidden. Both have to be right.
            out.push(`**Wer darf das:** ${cap.audience?.label ?? 'nicht angegeben'}`);
            out.push('');
            out.push(`**Auch genannt:** ${cap.aliases.join(' · ')}`);
            out.push('');

            if (cap.steps.length > 0) {
                out.push('**Antwort:**');
                out.push('');
                cap.steps.forEach((step, i) => out.push(`${i + 1}. ${readable(step)}`));
                out.push('');
            } else {
                out.push('**Antwort:** keine Schritte hinterlegt.');
                out.push('');
            }

            if (cap.prerequisites.length > 0) {
                out.push('**Voraussetzung:**');
                out.push('');
                for (const prerequisite of cap.prerequisites) out.push(`- ${readable(prerequisite.text)}`);
                out.push('');
            }

            if (cap.note) {
                out.push(`> ${readable(cap.note)}`);
                out.push('');
            }

            out.push(`**Frage zum Testen:** „${cap.aliases[0]}?"`);
            out.push('');
            out.push('Prüfen: `[ ]` Seite richtig · `[ ]` Schritte richtig · `[ ]` Aliase passend · `[ ]` Berechtigung richtig');
            out.push('');
        }

        out.push('---');
        out.push('');
    }

    return out.join('\n');
}

/**
 * Capability ids the reader has already ticked off in the probe list.
 *
 * The sheet is regenerated from the catalog, but the ticks are the one part of
 * it that only a person produces. They have to survive regeneration, otherwise
 * running `catalog:questions` after every catalog change throws away the work —
 * and the artifact gate would fight the reader instead of serving them.
 */
export function readCheckedIds(text) {
    const checked = new Set();
    if (!text) return checked;
    for (const m of text.matchAll(/^\s*- \[[xX]\] `([^`]+)`/gm)) checked.add(m[1]);
    return checked;
}

/**
 * The manual probe list: one question per capability, plus what the catalog
 * would answer.
 *
 * The review sheet asks "is this entry true?"; this sheet asks "does the
 * assistant route the question to this entry?" — a different failure mode. A
 * capability can be internally correct and still never be matched, because the
 * aliases are not how a user talks, and no gate can see that.
 *
 * The question is the first alias on purpose: it couples "the wording reached
 * the right entry" to the same run. The expected answer is the navigator
 * projection, so a mismatch is a catalogue bug, not a wording preference.
 */
export function toVerificationQuestions({ version, capabilities }, guide = {}, checked = new Set(), ambiguities = [], audienceOf = null) {
    const navigator = toNavigatorProjection({ version, capabilities }, guide, audienceOf);
    const modules = [...new Set(navigator.capabilities.map((c) => c.module))];

    const noSteps = navigator.capabilities.filter((c) => c.steps.length === 0);
    const noPage = navigator.capabilities.filter((c) => !c.ui);
    const noAudience = navigator.capabilities.filter((c) => !c.audience);

    const out = [];
    out.push('# Katalog-Prüffragen');
    out.push('');
    out.push('Generated by `npm run catalog:questions`. Do not edit.');
    out.push('');
    out.push('Eine Frage pro Eintrag, um den Assistenten von Hand zu prüfen. Die Frage ist der');
    out.push('erste Alias — damit prüfst du in einem Durchgang mit, ob die Alltagssprache beim');
    out.push('richtigen Eintrag landet. „Erwartet" ist die Antwort, die der Katalog hergibt;');
    out.push('weicht der Assistent davon ab, ist der Katalog falsch, nicht die Frage.');
    out.push('');
    out.push('Abgehakte Einträge (`[x]`) bleiben beim Neuerzeugen erhalten — setz dein Kreuz');
    out.push('direkt in die Kästchen, `npm run catalog:questions` überschreibt es nicht.');
    out.push('');
    out.push(`**${navigator.capabilities.length} Einträge** in ${modules.length} Modulen, `
        + `${checked.size} bereits abgehakt.`);
    out.push('');
    out.push(`Ohne Schritte (${noSteps.length}): ${noSteps.map((c) => `\`${c.id}\``).join(', ')} —`
        + ' hier ist die richtige Antwort „dazu habe ich keine Anleitung".');
    out.push('');
    out.push(`Ohne Seitenanker (${noPage.length}): ${noPage.map((c) => `\`${c.id}\``).join(', ')}.`);
    out.push('');
    out.push('Jeder Eintrag nennt unter „Wer darf das“ den Kreis, der ihn bedienen kann. Stimmt');
    out.push('das nicht, ist es derselbe Fehler wie ein falscher Alias: Der Assistent schickt dann');
    out.push('jemanden zu einem Knopf, den es für ihn nicht gibt.');
    out.push('');
    if (noAudience.length > 0) {
        out.push(`Ohne Angabe (${noAudience.length}): ${noAudience.map((c) => `\`${c.id}\``).join(', ')}.`);
        out.push('');
    }
    out.push('| Modul | Einträge |');
    out.push('|---|---|');
    for (const moduleName of modules) {
        const count = navigator.capabilities.filter((c) => c.module === moduleName).length;
        out.push(`| \`${moduleName}\` | ${count} |`);
    }
    out.push('');

    for (const moduleName of modules) {
        const inModule = navigator.capabilities.filter((c) => c.module === moduleName);
        out.push(`## \`${moduleName}\` (${inModule.length})`);
        out.push('');

        for (const cap of inModule) {
            const page = cap.ui ? `\`${cap.ui}\`` : 'keine Seite';
            out.push(`- [${checked.has(cap.id) ? 'x' : ' '}] \`${cap.id}\` · Seite ${page}`);
            out.push(`  - Frage: „${cap.aliases[0]}"`);
            const second = cap.aliases[1];
            if (second) out.push(`  - Auch: „${second}"`);
            out.push(cap.steps.length > 0
                ? `  - Erwartet: ${cap.steps.map(readable).join(' → ')}`
                : '  - Erwartet: keine Anleitung hinterlegt');
            // Right after the expected answer: a correct path to a control the
            // reader cannot see is still a wrong answer.
            out.push(`  - Wer darf das: ${cap.audience?.label ?? 'nicht angegeben'}`);
            if (cap.prerequisites.length > 0) {
                // A separate line, because it is a different kind of statement:
                // not what the answer says, but what the answer assumes.
                out.push(`  - Voraussetzung: ${cap.prerequisites.map((p) => p.text).join(' · ')}`);
            }
            if (cap.note) out.push(`  - Hinweis: ${readable(cap.note)}`);
        }

        out.push('');
    }

    out.push('---');
    out.push('');
    out.push('## Rückfragen statt Antworten');
    out.push('');
    out.push('Diese Formulierungen nennen eine Sache, die es an mehreren Stellen gibt.');
    out.push('Erwartet ist keine Antwort, sondern eine Rückfrage mit genau diesen Orten.');
    out.push('');
    if (ambiguities.length === 0) {
        out.push('_keine deklariert_');
    }
    for (const ambiguity of ambiguities) {
        out.push(`- ${ambiguity.question}`);
        out.push(`  - Frage: ${ambiguity.phrases.map((phrase) => `„${phrase}"`).join(' · ')}`);
        out.push(`  - Erwartet: ${ambiguity.options.map((option) => {
            const capability = navigator.capabilities.find((c) => c.id === option.capability);
            return `${capability?.pageLabel ?? option.capability} (${option.hint})`;
        }).join(' · ')}`);
    }

    out.push('');
    out.push('---');
    out.push('');
    out.push('## Alle Fragen am Stück');
    out.push('');
    out.push('Zum Einfügen in den Assistenten, eine Frage pro Zeile.');
    out.push('');
    navigator.capabilities.forEach((cap, i) => {
        out.push(`${i + 1}. ${cap.aliases[0]}?`);
    });

    return out.join('\n');
}
