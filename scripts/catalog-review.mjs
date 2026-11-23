#!/usr/bin/env node
/**
 * Writes the review sheet: `npm run catalog:review`.
 *
 * The other artifacts are consumed by machines and checked by gates. This one
 * exists for a person deciding whether each entry is *true about the app* —
 * which needs someone who knows what a nurse says and where a button sits.
 *
 * The sheet is committed and gated with the other artifacts, so "reviewed" can
 * never mean "reviewed a version from before the last change". The assembly
 * lives in `catalog-lib.mjs` for exactly that reason: the generator and the gate
 * must produce the same text.
 */

import fs from 'node:fs';
import path from 'node:path';

import {
    loadAudience,
    loadCatalog,
    loadGuide,
    repoRoot,
    toReviewSheet,
} from './catalog-lib.mjs';

const OUT = path.join(repoRoot, 'docs', 'catalog-review.md');

const catalog = await loadCatalog();
const guide = await loadGuide();
const { audienceOf } = await loadAudience();
const sheet = toReviewSheet(catalog, guide, audienceOf);

fs.writeFileSync(OUT, `${sheet}\n`);

const withSteps = catalog.capabilities.filter((c) => guide[c.id]).length;
const withPage = catalog.capabilities.filter((c) => c.ui).length;
console.log(`  ${path.relative(repoRoot, OUT)} — ${catalog.capabilities.length} entries, `
    + `${withSteps} with steps, ${withPage} with a page.`);
