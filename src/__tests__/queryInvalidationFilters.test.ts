/**
 * Guards the TanStack Query v5 filter shape of `invalidateQueries`.
 *
 * v4 accepted a bare array (`invalidateQueries(['wishes'])`). v5 reads
 * `filters.queryKey`, so an array — which has no `queryKey` property — matches
 * **every query in the cache**: `QueryCache.findAll` sees a non-empty object,
 * `matchQuery` then finds no `queryKey` and no `type`, and returns every query.
 *
 * That is not a cosmetic difference. On the dashboard each wish decision called
 * it three times with different arrays, so every "Merken" click refetched all
 * mounted lists (doctors, shifts, wishes, workplaces, timeslots, notifications,
 * absences, news feed, …). After roughly ten wishes the shared IP hit the API
 * rate limiter ("Too many requests") and the plan appeared to hang.
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const srcRoot = path.join(repoRoot, 'src');

/** `invalidateQueries(` immediately followed by an array literal. */
const ARRAY_FILTER = /invalidateQueries\(\s*\[/;

/** Recursively collect the application sources (tests excluded). */
function collectSourceFiles(dir: string, files: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const fullPath = path.join(dir, entry);
    if (statSync(fullPath).isDirectory()) {
      if (entry === '__tests__' || entry === '__component_tests__' || entry === 'node_modules') {
        continue;
      }
      collectSourceFiles(fullPath, files);
      continue;
    }
    if (/\.(ts|tsx)$/.test(entry) && !/\.test\.(ts|tsx)$/.test(entry)) {
      files.push(fullPath);
    }
  }
  return files;
}

describe('query invalidation filters', () => {
  it('never passes a bare array to invalidateQueries', () => {
    const offenders = collectSourceFiles(srcRoot)
      .filter((file) => ARRAY_FILTER.test(readFileSync(file, 'utf8')))
      .map((file) => path.relative(repoRoot, file));

    expect(offenders).toEqual([]);
  });
});
