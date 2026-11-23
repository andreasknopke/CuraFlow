#!/usr/bin/env node
/**
 * Writes the manual probe list: `npm run catalog:questions`.
 *
 * `catalog:review` asks whether an entry is true. This sheet asks a different
 * question that no gate can answer: does a user's phrasing reach the right
 * entry at all? That fails when the aliases are office language rather than
 * ward language, and it is invisible to every check in `catalog:check`.
 *
 * Two kinds of content live in the file: everything above a tick comes from the
 * catalog, and the ticks come from the reader. Regenerating therefore re-reads
 * the existing ticks first — losing them would make the workflow pointless, and
 * having the gate demand their removal would make the gate the enemy.
 */

import fs from 'node:fs';
import path from 'node:path';

import {
    loadAmbiguities,
    loadAudience,
    loadCatalog,
    loadGuide,
    readCheckedIds,
    repoRoot,
    toVerificationQuestions,
} from './catalog-lib.mjs';

const OUT = path.join(repoRoot, 'docs', 'catalog-questions.md');

const catalog = await loadCatalog();
const guide = await loadGuide();
const ambiguities = await loadAmbiguities();
const { audienceOf } = await loadAudience();

const previous = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
const checked = readCheckedIds(previous);
const sheet = toVerificationQuestions(catalog, guide, checked, ambiguities, audienceOf);

const known = new Set(catalog.capabilities.map((c) => c.id));
const orphans = [...checked].filter((id) => !known.has(id));

fs.writeFileSync(OUT, `${sheet}\n`);

console.log(`  ${path.relative(repoRoot, OUT)} — ${catalog.capabilities.length} questions, `
    + `${checked.size} kept as checked.`);
if (orphans.length) {
    // A renamed capability takes its tick with it: the reader tested something
    // that no longer exists, so the mark has to go rather than move silently.
    console.warn(`  dropped ticks for unknown ids: ${orphans.join(', ')}`);
}
