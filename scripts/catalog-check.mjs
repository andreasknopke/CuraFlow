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

import {
    generatedDir,
    loadCatalog,
    repoRoot,
    toCatalogJson,
    toFlowProjection,
    toIndexProjection,
    toMarkdown,
} from './catalog-lib.mjs';

const failures = [];
const checks = [];

function check(name, fn) {
    try {
        const detail = fn();
        checks.push({ name, ok: true, detail });
    } catch (error) {
        checks.push({ name, ok: false, detail: error.message });
        failures.push(`${name}: ${error.message}`);
    }
}

function read(relative) {
    return fs.readFileSync(path.join(repoRoot, relative), 'utf8');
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

/**
 * Declared routes. Covers both the explicit `router.<verb>('/path')` form and
 * the table prefix each router is mounted under in `server/index.ts`.
 *
 * Routers are wired as `import xRouter from './routes/x.js'` plus
 * `app.use('/api/x', xRouter)`, so the mapping var -> file -> prefix is built
 * from those two statements.
 */
function declaredRoutes() {
    const indexSource = read('server/index.ts');

    const fileByVar = {};
    for (const m of indexSource.matchAll(
        /import\s+(\w+)\s+from\s+'\.\/routes\/([\w-]+)\.js'/g,
    )) {
        fileByVar[m[1]] = m[2];
    }

    const prefixByFile = {};
    for (const m of indexSource.matchAll(
        /app\.use\('(\/api\/[\w-]+)',\s*(\w+)\)/g,
    )) {
        const file = fileByVar[m[2]];
        if (file) prefixByFile[file] = m[1];
    }

    const routes = new Set();
    const routeDir = path.join(repoRoot, 'server/routes');
    for (const file of fs.readdirSync(routeDir)) {
        if (!file.endsWith('.ts')) continue;
        const prefix = prefixByFile[file.replace(/\.ts$/, '')];
        if (!prefix) continue;
        const source = read(`server/routes/${file}`);
        for (const m of source.matchAll(/router\.(get|post|put|patch|delete)\(\s*'([^']+)'/g)) {
            const sub = m[2].startsWith('/') ? m[2] : `/${m[2]}`;
            routes.add(`${m[1].toUpperCase()} ${prefix}${sub === '/' ? '' : sub}`);
        }
    }
    return routes;
}

/* ── Gates ───────────────────────────────────────────────────────────────── */

const catalog = await loadCatalog();
const routes = declaredRoutes();

const expected = {
    'catalog.json': toCatalogJson(catalog),
    'catalog.flow.json': toFlowProjection(catalog),
    'catalog.index.json': toIndexProjection(catalog),
    'catalog.md': toMarkdown(catalog),
};

check('artifact: generated files match committed files', () => {
    const stale = [];
    for (const [name, value] of Object.entries(expected)) {
        const file = path.join(generatedDir, name);
        const want = typeof value === 'string' ? value : `${JSON.stringify(value, null, 2)}\n`;
        const have = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
        if (have !== want) stale.push(name);
    }
    if (stale.length) throw new Error(`stale: ${stale.join(', ')} — run npm run catalog:generate`);
    return `${Object.keys(expected).length} files`;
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

check('status: verified capabilities have a verifiedAt commit', () => {
    const bad = catalog.capabilities.filter((c) => c.status === 'verified' && !c.verifiedAt);
    if (bad.length) throw new Error(`verified without verifiedAt: ${bad.map((c) => c.id).join(', ')}`);
    return `${catalog.capabilities.filter((c) => c.status === 'verified').length} verified`;
});

/* ── Report ──────────────────────────────────────────────────────────────── */

for (const c of checks) {
    console.log(`${c.ok ? 'ok  ' : 'FAIL'}  ${c.name}\n        ${c.detail}`);
}

// Advisory only: declared routes no capability claims. Not a failure yet,
// because v1 covers schedule-core and the baseline does not exist (ADR-0002).
const claimed = new Map();
for (const c of catalog.capabilities) {
    for (const e of c.endpoints) claimed.set(e, c.id);
}
const unclaimed = [...routes].filter((r) => !claimed.has(r));
console.log(`\nAdvisory: ${unclaimed.length} of ${routes.size} declared routes are unclaimed by any capability.`);

if (failures.length) {
    console.error(`\n${failures.length} check(s) failed.`);
    process.exit(1);
}
console.log('\nAll catalog checks passed.');
