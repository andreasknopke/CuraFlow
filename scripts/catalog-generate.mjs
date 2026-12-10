#!/usr/bin/env node
/**
 * Writes every catalog artifact from the single source.
 *
 *   npm run catalog:generate
 *
 * Derived files (never edit by hand):
 *   server/catalog/generated/catalog.json
 *   server/catalog/generated/catalog.schema.json
 *   server/catalog/generated/catalog.flow.json
 *   server/catalog/generated/catalog.index.json
 *   server/catalog/generated/catalog.navigator.json
 *   server/catalog/generated/catalog.md
 */

import fs from 'node:fs';
import path from 'node:path';

import {
    generatedDir,
    loadAudience,
    loadCatalog,
    loadGuide,
    loadJsonSchema,
    toCatalogJson,
    toFlowProjection,
    toIndexProjection,
    toMarkdown,
    toNavigatorProjection,
} from './catalog-lib.mjs';

const catalog = await loadCatalog();
const guide = await loadGuide();
const { audienceOf } = await loadAudience();
fs.mkdirSync(generatedDir, { recursive: true });

/** Stable key order and 2-space indent, so a regenerated file diffs cleanly. */
function write(name, value) {
    const body = typeof value === 'string' ? value : `${JSON.stringify(value, null, 2)}\n`;
    const file = path.join(generatedDir, name);
    fs.writeFileSync(file, body);
    const kb = (Buffer.byteLength(body) / 1024).toFixed(1);
    console.log(`  ${name.padEnd(22)} ${kb} KB`);
}

write('catalog.json', toCatalogJson(catalog));
write('catalog.schema.json', await loadJsonSchema());
write('catalog.flow.json', toFlowProjection(catalog));
write('catalog.index.json', toIndexProjection(catalog));
write('catalog.navigator.json', toNavigatorProjection(catalog, guide, audienceOf));
write('catalog.md', toMarkdown(catalog));

const count = catalog.capabilities.length;
const rules = new Set(
    catalog.capabilities.flatMap((c) => c.preconditions.filter((p) => p.kind === 'validation').map((p) => p.ruleId)),
);
const unmodelled = new Set(catalog.capabilities.flatMap((c) => c.unmodelledRules ?? []));

console.log(`\n${count} capabilities, ${rules.size} rules cited, ${unmodelled.size} rules listed as unmodelled.`);
