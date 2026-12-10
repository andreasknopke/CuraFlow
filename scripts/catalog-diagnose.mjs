#!/usr/bin/env node
/**
 * Turns a `catalog:check` failure into a decision the agent (or a human) can act
 * on. It runs the exact same gates as `catalog:check` — via that script's
 * `--json` report, so the two can never disagree — then attaches, per failed
 * gate, a tier and the enumerated resolutions.
 *
 * Tiers:
 *   deterministic  one correct fix, already a command; safe to run unattended
 *   decision       the direction of truth (catalog vs. code) is ambiguous; ask
 *                  before editing, never assume
 *
 * Output:
 *   stdout               the JSON report below (also written to
 *                        ./catalog-violations.json for CI artifact upload)
 *   exit code            0 when the catalog is clean, 1 when a gate failed
 *
 * A resolution carries `command` only when it is a deterministic regeneration.
 * Decision-tier resolutions are deliberately command-free: the whole point is
 * that the next step is a choice, not a runbook.
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..');

/**
 * The resolution space, keyed by the exact gate name from `catalog:check`.
 *
 * Deterministic entries repeat the command the check's own message already
 * suggests, so the agent can offer it as a single "fix it" action. Decision
 * entries list the legal moves without picking one — most failures can be fixed
 * on either side of the catalog/code boundary, and which side is right is a
 * judgement the agent must surface, not make.
 */
const RESOLUTIONS = {
    'artifact: generated files match committed files': {
        tier: 'deterministic',
        resolutions: [
            { action: 'Regenerate the derived artifacts and review sheet', command: 'npm run catalog:generate && npm run catalog:review' },
        ],
    },
    'e2e: generated browser specs match the catalog': {
        tier: 'deterministic',
        resolutions: [
            { action: 'Regenerate the browser specs', command: 'npm run catalog:e2e:generate' },
        ],
    },
    'route: the baseline only ratchets down': {
        tier: 'deterministic',
        resolutions: [
            { action: 'Prune the baseline routes that are now claimed', command: 'npm run catalog:baseline:prune' },
        ],
    },

    'route: no newly unclaimed route appeared': {
        tier: 'decision',
        resolutions: [
            { action: 'Document the new route as a capability' },
            { action: 'Record it as an unclaimed baseline route', command: 'npm run catalog:baseline' },
            { action: 'Revert the change that added the route' },
        ],
    },
    'route: every endpoints entry names a declared route': {
        tier: 'decision',
        resolutions: [
            { action: 'Fix the endpoint in the catalog' },
            { action: 'Restore or rename the route in code' },
            { action: 'Revert the change that removed the route' },
        ],
    },
    'permission: requiredPermission is a PERMISSION_KEYS value': {
        tier: 'decision',
        resolutions: [
            { action: 'Fix requiredPermission in the catalog' },
            { action: 'Restore or rename the permission key' },
            { action: 'Revert the change' },
        ],
    },
    'anchor: every ui names a page declared in pages.config.ts': {
        tier: 'decision',
        resolutions: [
            { action: 'Fix the ui page key in the catalog' },
            { action: 'Restore or rename the page in pages.config.ts' },
            { action: 'Revert the change' },
        ],
    },
    'rule: every cited ruleId exists in RULES': {
        tier: 'decision',
        resolutions: [
            { action: 'Fix the cited ruleId in the catalog' },
            { action: 'Restore or rename the rule in the validation registry' },
            { action: 'Revert the change' },
        ],
    },
    'rule: no rule class is missing the registry': {
        tier: 'decision',
        resolutions: [
            { action: 'Give the rule class an id and register it' },
            { action: 'Revert the change' },
        ],
    },
    'rule: every registered rule is cited or listed as unmodelled': {
        tier: 'decision',
        resolutions: [
            { action: 'Cite the rule in the capability it applies to' },
            { action: 'List the rule under unmodelledRules' },
            { action: 'Revert the change' },
        ],
    },
    'rule: every emitted ruleId is either its class id or a registered rule': {
        tier: 'decision',
        resolutions: [
            { action: 'Register the emitted id as a first-class rule' },
            { action: 'Add the emitted id to the KNOWN_UNDECLARED allowlist' },
            { action: 'Revert the change' },
        ],
    },
    'severity: validation preconditions carry the rule severity': {
        tier: 'decision',
        resolutions: [
            { action: 'Fix the severity in the catalog to match the rule' },
            { action: 'Fix the rule severity to match the catalog' },
            { action: 'Revert the change' },
        ],
    },
    'ui: every control named in a guide step exists on screen': {
        tier: 'decision',
        resolutions: [
            { action: 'Fix the guide step to cite the real label or icon' },
            { action: 'Restore the label or icon in the UI' },
            { action: 'Revert the change' },
        ],
    },
    'guide: every guide entry names a real capability': {
        tier: 'decision',
        resolutions: [
            { action: 'Fix or remove the orphaned guide entry' },
            { action: 'Restore the capability id' },
            { action: 'Revert the change' },
        ],
    },
    'schema: the catalog satisfies its own published schema': {
        tier: 'decision',
        resolutions: [
            { action: 'Fix the capability so it satisfies the published schema' },
            { action: 'Revert the edit that broke the schema' },
        ],
    },
    'status: verified capabilities have a verifiedAt commit': {
        tier: 'decision',
        resolutions: [
            { action: 'Add a verifiedAt commit to the verified capability' },
            { action: 'Drop the capability back to draft' },
            { action: 'Revert the change' },
        ],
    },
    'status: verified capabilities list every modelled rule as tested': {
        tier: 'decision',
        resolutions: [
            { action: 'Add the missing rules to verifiedRules' },
            { action: 'Drop the capability back to draft' },
            { action: 'Revert the change' },
        ],
    },
    'status: verified capabilities have not outlived their sources': {
        tier: 'decision',
        resolutions: [
            { action: 'Re-verify: bump verifiedAt to the current commit' },
            { action: 'Drop the capability back to draft' },
            { action: 'Revert the source change' },
        ],
    },
};

const probe = spawnSync(
    process.execPath,
    [path.join(here, 'catalog-check.mjs'), '--json'],
    { cwd: repoRoot, encoding: 'utf8' },
);

if (probe.status !== 0 && probe.status !== 1) {
    console.error('catalog:check could not run:', probe.stderr || `exit code ${probe.status}`);
    process.exit(probe.status ?? 1);
}

let report;
try {
    report = JSON.parse(probe.stdout);
} catch {
    console.error('catalog:check --json did not return valid JSON. Raw output:\n');
    console.error(probe.stdout);
    process.exit(1);
}

const violations = (report.checks ?? [])
    .filter((c) => !c.ok)
    .map((c) => {
        const r = RESOLUTIONS[c.name] ?? { tier: 'unknown', resolutions: [] };
        return {
            gate: c.name,
            tier: r.tier,
            detail: c.detail,
            resolutions: r.resolutions,
        };
    });

const output = {
    ok: violations.length === 0,
    violatedGates: violations.length,
    violations,
};

const outPath = path.join(repoRoot, 'catalog-violations.json');
fs.writeFileSync(outPath, `${JSON.stringify(output, null, 2)}\n`);
console.log(JSON.stringify(output, null, 2));

process.exit(violations.length ? 1 : 0);
