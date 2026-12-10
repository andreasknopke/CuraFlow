#!/usr/bin/env node
/**
 * Writes `server/catalog/unclaimed-baseline.json`.
 *
 *   npm run catalog:baseline          add every currently unclaimed route
 *   npm run catalog:baseline:prune    drop entries that are now claimed or gone
 *
 * Deliberately separate from `catalog:generate`: a baseline that grew on every
 * build would silently absorb new debt, which is the opposite of what it is for
 * (ADR-0002, "only ratchets down"). Run this when you have decided that a route
 * is genuinely out of scope for now — not to make a red build green.
 */

import fs from 'node:fs';
import path from 'node:path';

import { generatedBaselinePath, repoRoot, readText, declaredRoutes } from './catalog-lib.mjs';

const prune = process.argv.includes('--prune');

const routes = declaredRoutes();
const catalog = JSON.parse(
    fs.readFileSync(path.join(repoRoot, 'server', 'catalog', 'generated', 'catalog.json'), 'utf8'),
);

const claimed = new Set(catalog.capabilities.flatMap((c) => c.endpoints));
const unclaimed = [...routes.keys()].filter((r) => !claimed.has(r)).sort();

let entries = unclaimed;
if (prune) {
    const existing = fs.existsSync(generatedBaselinePath)
        ? JSON.parse(readText('server/catalog/unclaimed-baseline.json')).unclaimed
        : [];
    // Keep only entries that are still genuinely unclaimed: a route that got
    // claimed, or that no longer exists, must leave the baseline.
    entries = existing.filter((r) => unclaimed.includes(r)).sort();
}

fs.writeFileSync(
    generatedBaselinePath,
    `${JSON.stringify(
        {
            note: 'Routes no capability claims yet. Only shrinks. See ADR-0002 and ADR-0003.',
            totalRoutes: routes.size,
            unclaimed: entries,
        },
        null,
        2,
    )}\n`,
);

console.log(
    `${prune ? 'Pruned' : 'Wrote'} ${entries.length} unclaimed route(s) `
    + `(${routes.size} declared, ${claimed.size} claimed).`,
);
