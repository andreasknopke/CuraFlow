#!/usr/bin/env node
/**
 * Writes the manual probe list: `npm run catalog:questions`.
 *
 * `catalog:review` asks whether an entry is true. This sheet asks a different
 * question that no gate can answer: does the assistant route a question a real
 * user would ask to the right entry at all? That fails when the aliases are
 * office language rather than ward language, and it is invisible to every check
 * in `catalog:check`.
 *
 * Committed and gated with the other derived artifacts, so a probe list cannot
 * describe a catalog from before the last change.
 */

import fs from 'node:fs';
import path from 'node:path';

import {
    loadCatalog,
    loadGuide,
    repoRoot,
    toVerificationQuestions,
} from './catalog-lib.mjs';

const OUT = path.join(repoRoot, 'docs', 'catalog-questions.md');

const catalog = await loadCatalog();
const guide = await loadGuide();
const sheet = toVerificationQuestions(catalog, guide);

fs.writeFileSync(OUT, `${sheet}\n`);

const navigatorCount = catalog.capabilities.length;
const withoutSteps = catalog.capabilities.filter((c) => !guide[c.id]).length;
console.log(`  ${path.relative(repoRoot, OUT)} — ${navigatorCount} questions, `
    + `${withoutSteps} without steps.`);
