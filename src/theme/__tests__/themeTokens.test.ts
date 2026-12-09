/**
 * Guards for the themed neutral palette in `src/index.css`.
 *
 * Both rules encode bugs that were actually shipped and are invisible in
 * review:
 *
 *  1. A neutral step written as a fixed value (`--cf-slate-500: 215 16% 47%`)
 *     stops reacting to `--cf-bg-brightness`, so dimming the day mode washes
 *     the backgrounds but not the text on top of them.
 *  2. A `dark:` variant on a themed `slate` utility inverts twice. `slate` is
 *     already inverted by the `.dark` block, so `bg-slate-200 text-slate-800
 *     dark:bg-slate-600/30 dark:text-slate-100` renders as a *light* band with
 *     *dark* text in the dark theme (measured 1.66 : 1).
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const indexCssPath = path.join(repoRoot, 'src/index.css');

/** Every neutral step that has to follow the day-mode brightness. */
const BRIGHTNESS_AWARE_STEPS = [
  '--cf-surface',
  '--cf-slate-50',
  '--cf-slate-100',
  '--cf-slate-200',
  '--cf-slate-300',
  '--cf-slate-400',
  '--cf-slate-500',
  '--cf-slate-600',
  '--cf-slate-700',
  '--background',
  '--card',
  '--popover',
  '--secondary',
  '--muted',
  '--accent',
  '--border',
  '--input',
  '--sidebar-background',
];

function readIndexCss(): string {
  return readFileSync(indexCssPath, 'utf8');
}

/** CSS with block comments removed, so commented-out examples never match. */
function readIndexCssSource(): string {
  return readIndexCss().replace(/\/\*[\s\S]*?\*\//g, '');
}

/** The declarations of a block, given the line that opens it. */
function declarationsOf(css: string, blockStartPattern: RegExp): Record<string, string> {
  const start = css.search(blockStartPattern);
  expect(start, `block ${blockStartPattern} not found in index.css`).toBeGreaterThanOrEqual(0);
  const body = css.slice(start);
  const end = body.indexOf('}');
  const block = body.slice(0, end);

  const declarations: Record<string, string> = {};
  for (const line of block.split('\n')) {
    const match = line.match(/^\s*(--[\w-]+)\s*:\s*([^;]+);/);
    if (match) declarations[match[1]] = match[2].trim();
  }
  return declarations;
}

function sourceFiles(dir: string, extensions: string[]): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...sourceFiles(full, extensions));
      continue;
    }
    if (extensions.some((ext) => entry.endsWith(ext))) out.push(full);
  }
  return out;
}

describe('day-mode neutral palette', () => {
  it('derives every neutral step from the brightness token', () => {
    const dayMode = declarationsOf(readIndexCssSource(), /:root\s*\{/);

    for (const step of BRIGHTNESS_AWARE_STEPS) {
      expect(dayMode[step], `${step} must be declared in :root`).toBeDefined();
      expect(dayMode[step], `${step} must follow --cf-bg-brightness`).toContain('--cf-bg-brightness');
    }
  });

  it('keeps the dark theme independent of the brightness token', () => {
    const darkMode = declarationsOf(readIndexCssSource(), /\n\s*\.dark\s*\{/);

    for (const step of ['--cf-surface', '--cf-slate-50', '--cf-slate-200', '--cf-grid-line']) {
      expect(darkMode[step], `${step} must be declared in .dark`).toBeDefined();
      expect(darkMode[step], `${step} must be absolute in the dark theme`).not.toContain('--cf-bg-brightness');
    }
  });
});

describe('themed slate utilities', () => {
  it('are never used with a dark: variant (the palette already inverts)', () => {
    // `slate` resolves through `--cf-slate-*`, which the `.dark` block inverts.
    // A `dark:` variant on top of that inverts a second time and puts dark text
    // on a light band.
    const forbidden = /\bdark:(?:bg|text|border|ring|from|to|via|fill|stroke)-slate-\d{2,3}\b/;
    const offenders: string[] = [];

    for (const file of sourceFiles(path.join(repoRoot, 'src'), ['.ts', '.tsx'])) {
      if (file.includes('__tests__') || file.includes('__component_tests__')) continue;
      const lines = readFileSync(file, 'utf8').split('\n');
      lines.forEach((line, index) => {
        if (forbidden.test(line)) {
          offenders.push(`${path.relative(repoRoot, file)}:${index + 1} ${line.trim()}`);
        }
      });
    }

    expect(offenders, `slate is themed; drop the dark: variant:\n${offenders.join('\n')}`).toEqual([]);
  });
});
