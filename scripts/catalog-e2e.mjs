#!/usr/bin/env node
/**
 * Generates the browser-level control spec from the published catalog (ADR-0006).
 *
 *   node scripts/catalog-e2e.mjs      write e2e/specs/catalog/controls.spec.ts
 *   npm run catalog:e2e               generate, then run just that file
 *
 * Why this exists. `catalog:check` verifies a cited button label occurs
 * somewhere in `src/`. That is a weaker claim than the one the assistant makes:
 * the guide says "klicke auf diesen Button, auf dieser Seite". A label can exist
 * three files away and still be the wrong instruction — which is exactly how
 * `Settings2` shipped for a button that renders `<Settings />`.
 *
 * This closes the gap in a real browser: for every control a step cites, assert
 * a control with that accessible name is visible on the capability's page. Icons
 * are located by the class lucide puts on the element, so a symbol-only button
 * is checked too, not skipped.
 *
 * What it still cannot check is on the review sheet, not here: that the steps
 * *lead somewhere*, that the aliases match how staff speak, and that the
 * permission suits the role. Those need a reader, or an agent that reports
 * rather than patches.
 *
 * The output is committed and gated by `catalog:check`, so a stale generated
 * spec fails the build instead of promising coverage it no longer has.
 */

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { readText, repoRoot } from './catalog-lib.mjs';

const OUT = path.join(repoRoot, 'e2e', 'specs', 'catalog', 'controls.spec.ts');
const PAGES_OUT = path.join(repoRoot, 'e2e', 'specs', 'catalog', 'pages.spec.ts');

const MARKER = /\{\{\s*(button|tab|menu|icon)\s*:\s*([^}]+?)\s*\}\}/g;

/** Same rule lucide uses, mirrored so the selector matches what it renders. */
function lucideClass(name) {
    return name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
}

/** `createPageUrl` in src/utils: the key, lowercased. */
function pageUrl(key) {
    return `/${key.toLowerCase()}`;
}

/** The login page is the redirect target, so a redirect guard on it is meaningless. */
function isLoginPage(key) {
    return key === 'AuthLogin';
}

/** Single-quoted TS string, matching the repo style. */
function q(value) {
    return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

function controlsOf(capability) {
    const controls = [];
    // A step that names a dialog is talking about a control inside it, and that
    // control is not on screen until someone opens the dialog. The flag carries
    // forward: once a path says "scrolle im Dialog", every later control in
    // that path is inside it. Those labels are still gated by `catalog:check`
    // (each must be the text of a real `<Button>` somewhere), but the browser
    // cannot see them from the page.
    let inDialog = false;
    for (const step of capability.steps ?? []) {
        if (/\bDialog\b/i.test(step)) inDialog = true;
        for (const match of step.matchAll(MARKER)) {
            controls.push({ kind: match[1], value: match[2].trim(), inDialog });
        }
    }
    return controls;
}

function renderControlTest(capability, controls) {
    const lines = [
        `  test(${q(`${capability.id} — ${capability.label}`)}, async ({ page }) => {`,
        `    await page.goto(${q(pageUrl(capability.ui))});`,
        "    await expect(page.getByTestId('app-shell')).toBeVisible();",
    ];
    if (!isLoginPage(capability.ui)) {
        lines.push("    await expect(page).not.toHaveURL(/\\/authlogin/);");
    }
    lines.push('');

    // A tab hides its panel until it is selected, so a control that lives in
    // that panel is invisible on page load. Select every cited tab first —
    // switching a tab writes no data — so the assertion that follows is about
    // the control and not about Radix unmounting inactive content.
    for (const tab of [...new Set(controls.filter((c) => c.kind === 'tab').map((c) => c.value))]) {
        lines.push(`    // {{tab:${tab}}}`);
        lines.push(`    await page.getByRole('tab', { name: ${q(tab)} }).first().click();`);
    }

    for (const control of controls) {
        if (control.kind === 'tab') continue; // asserted above

        if (control.inDialog) {
            // Documented gap rather than a silent skip: the step already says
            // which dialog holds it, so a reviewer follows one hop by hand.
            lines.push(`    // {{${control.kind}:${control.value}}} — im Dialog, hier nicht sichtbar`);
            continue;
        }

        if (control.kind === 'icon') {
            // lucide puts `lucide-<kebab-name>` on the rendered <svg>. Class
            // matching is by whole token, so `lucide-settings` does not match
            // `lucide-settings2`.
            lines.push(`    // {{icon:${control.value}}}`);
            lines.push(`    await expect(page.locator('svg.lucide-${lucideClass(control.value)}').first()).toBeVisible();`);
            continue;
        }

        // A menu label is usually a `label` prop inside its trigger, so the
        // button is what the browser can find by accessible name.
        lines.push(`    // {{${control.kind}:${control.value}}}`);
        lines.push(`    await expect(page.getByRole('button', { name: ${q(control.value)} }).first()).toBeVisible();`);
    }

    lines.push('  });');
    return lines.join('\n');
}

/**
 * One `describe` per page, so a reviewer reads the file the way they read the
 * app: everything that must be on Wochenplan, then everything on Team.
 */
function renderPageGroup(pageKey, capabilities) {
    const url = pageUrl(pageKey);
    const body = capabilities.map((c) => renderControlTest(c, controlsOf(c))).join('\n\n');

    return [
        `test.describe(${q(pageKey)}, () => {`,
        `  // ${url}`,
        body,
        '});',
    ].join('\n');
}

/** Every page a capability claims, so a broken page fails once, not per entry. */
function renderPageRenderGroup(pageKey) {
    const lines = [
        `test.describe(${q(pageKey)} + ' — Seite rendert', () => {`,
        `  test(${q(pageUrl(pageKey))}, async ({ page }) => {`,
        `    await page.goto(${q(pageUrl(pageKey))});`,
        "    await expect(page.getByTestId('app-shell')).toBeVisible();",
    ];
    if (!isLoginPage(pageKey)) {
        lines.push("    await expect(page).not.toHaveURL(/\\/authlogin/);");
    }
    lines.push('  });', '});');
    return lines.join('\n');
}

function renderSpec(capabilities) {
    const withControls = capabilities.filter((c) => c.ui && controlsOf(c).length > 0);
    const controlCount = withControls.reduce((sum, c) => sum + controlsOf(c).length, 0);
    const pages = [...new Set(capabilities.filter((c) => c.ui).map((c) => c.ui))].sort();

    const byPage = new Map();
    for (const capability of withControls) {
        const list = byPage.get(capability.ui) ?? [];
        list.push(capability);
        byPage.set(capability.ui, list);
    }

    const header = [
        '/**',
        ' * Generated by `npm run catalog:e2e` — do not edit.',
        ' *',
        ' * Every control a guide step cites, asserted to be visible on the page the',
        ' * capability claims. A renamed button, a moved tab or a removed symbol fails',
        ' * here, which is the failure a changed label is supposed to cause.',
        ' *',
        ` * ${withControls.length} capabilities, ${controlCount} controls, ${pages.length} pages.`,
        ' *',
        ' * A failure on a control that only exists inside a dialog is not a bug in',
        ' * this file: the guide is then missing the step that opens the dialog.',
        ' */',
        "import { expect, test } from '../../fixtures/auth';",
        "import { storageStatePaths } from '../../support/config';",
        '',
        '// Admin sees every control; a read-only account would fail for the wrong reason.',
        'test.use({ storageState: storageStatePaths.admin });',
    ].join('\n');

    const controlGroups = pages
        .filter((pageKey) => byPage.has(pageKey))
        .map((pageKey) => renderPageGroup(pageKey, byPage.get(pageKey)));

    return `${header}\n\n${controlGroups.join('\n\n')}\n`;
}

/** Pages that no step cites still have to render; this is where that is pinned. */
export function buildPageSpec(capabilities) {
    const pages = [...new Set(capabilities.filter((c) => c.ui).map((c) => c.ui))].sort();
    const header = [
        '/**',
        ' * Generated by `npm run catalog:e2e` — do not edit.',
        ' *',
        ' * Every page a capability claims renders for an admin. This is the cheapest',
        ' * way to catch a capability anchored to a page that no longer exists under',
        ' * that name, or one that throws on load.',
        ' */',
        "import { expect, test } from '../../fixtures/auth';",
        "import { storageStatePaths } from '../../support/config';",
        '',
        'test.use({ storageState: storageStatePaths.admin });',
    ].join('\n');

    return `${header}\n\n${pages.map(renderPageRenderGroup).join('\n\n')}\n`;
}

export async function buildSpecs() {
    const catalog = JSON.parse(
        readText(path.join('server', 'catalog', 'generated', 'catalog.navigator.json')),
    );

    return [
        { file: OUT, content: renderSpec(catalog.capabilities) },
        { file: PAGES_OUT, content: buildPageSpec(catalog.capabilities) },
    ];
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
    for (const { file, content } of await buildSpecs()) {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, content);
        const tests = (content.match(/^\s{2}test\(/gm) ?? []).length;
        console.log(`  ${path.relative(repoRoot, file).padEnd(40)} ${tests} test(s)`);
    }
}
