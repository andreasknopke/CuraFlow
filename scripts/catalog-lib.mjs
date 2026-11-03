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
import { fileURLToPath } from 'node:url';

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
    const mod = await import(`${modulePath}?v=${Date.now()}`);
    return { version: mod.catalogVersion, capabilities: mod.capabilities };
}

/**
 * The JSON Schema for the catalog, derived from the zod validator that
 * `catalog:check` enforces, so the published schema cannot disagree with the
 * enforced one (ADR-0005).
 */
export async function loadJsonSchema() {
    const modulePath = path.join(catalogDir, 'schema.ts');
    const mod = await import(`${modulePath}?v=${Date.now()}`);
    return mod.catalogJsonSchema();
}

/** The zod validator the published schema is derived from. */
export async function loadValidator() {
    const modulePath = path.join(catalogDir, 'schema.ts');
    const mod = await import(`${modulePath}?v=${Date.now()}`);
    return mod.CATALOG_SCHEMA;
}

/**
 * The UI instructions, keyed by capability id (ADR-0006).
 */
export async function loadGuide() {
    const modulePath = path.join(catalogDir, 'guide.ts');
    const mod = await import(`${modulePath}?v=${Date.now()}`);
    return mod.guide;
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
 * exists in the app — as a `SelectItem` and as a `div` heading — so a flat set of
 * strings would accept it for a button that actually reads "Teammitglied
 * hinzufügen". Requiring the label to be inside the same kind of element the
 * guide claims is what makes the check discriminate.
 *
 * Reading text is still approximate: a label assembled at runtime cannot be
 * found, and `menu` therefore also accepts quoted literals, because menu labels
 * are usually passed as a `label` prop rather than written inline.
 */
export function declaredUiLabels() {
    const byElement = { button: new Set(), tab: new Set() };
    const textNodes = new Set();
    const literals = new Set();
    const files = [];
    const walk = (dir) => {
        for (const entry of fs.readdirSync(path.join(repoRoot, dir), { withFileTypes: true })) {
            const rel = path.join(dir, entry.name);
            if (entry.isDirectory()) walk(rel);
            else if (/\.(tsx|ts)$/.test(entry.name) && rel.startsWith('src/')) files.push(rel);
        }
    };
    walk('src');

    /**
     * The text a user reads inside a JSX element: tags and `{…}` expressions
     * removed. A label that is assembled at runtime leaves nothing behind, which
     * is correct — an interpolated label cannot be verified, so the guide must
     * not claim it.
     */
    const innerText = (inner) => inner
        .replace(/<[^>]*>/g, ' ')
        .replace(/\{[^}]*\}/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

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

        for (const m of source.matchAll(/<Button\b[^>]*>([\s\S]*?)<\/Button>/g)) {
            const text = innerText(m[1]);
            if (text) byElement.button.add(text);
        }
        for (const m of source.matchAll(/<TabsTrigger\b[^>]*>([\s\S]*?)<\/TabsTrigger>/g)) {
            const text = innerText(m[1]);
            if (text) byElement.tab.add(text);
        }
    }

    return { byElement, textNodes, literals };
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
export function toNavigatorProjection({ version, capabilities }, guide = {}) {
    return {
        catalogVersion: version,
        capabilities: capabilities.map((c) => ({
            id: c.id,
            label: c.aliases[0] ?? c.summary,
            aliases: c.aliases,
            module: c.module,
            ui: c.ui ?? null,
            status: c.status,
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
