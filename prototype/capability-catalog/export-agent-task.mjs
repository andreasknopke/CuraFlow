// Throwaway export script for the capability-catalog prototype.
//
// Emits two files from the single source in planner.html, so the hand-over
// can't drift from the demo:
//
//   agent-task.md  — hand this to the flow-planning agent. Catalog + state +
//                    goal, and NO solver.
//   answer-key.md  — keep this. What the BFS planner found, for scoring.
//
// Run: node prototype/capability-catalog/export-agent-task.mjs
//
// Note: this is prototype scaffolding, not shipped code. Delete with the rest.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const htmlPath = path.join(here, 'planner.html');
const html = fs.readFileSync(htmlPath, 'utf8');

/* Same extraction trick as the demo's own checks: the pure module runs as-is. */
const start = html.indexOf('const WORLD = {');
const end = html.indexOf('* PAGE SHELL');
if (start === -1 || end === -1) {
  throw new Error('Could not locate the pure module in planner.html');
}
const moduleSource = `${html
  .slice(start, end)
  .replace(/\/\* =+\s*$/, '')}
export { WORLD, CATALOG, SCENARIOS, createState, findPlan, explainSteps };`;

const tmpPath = path.join(here, '.module-for-export.mjs');
fs.writeFileSync(tmpPath, moduleSource);
const mod = await import(`${tmpPath}?v=${Date.now()}`);
fs.unlinkSync(tmpPath);

const { WORLD, CATALOG, SCENARIOS, createState, findPlan } = mod;

/* ---- facts, rendered the way a consumer would see them ---- */
const FACT_ARITY = {
  qualified: ['doctor', 'position'],
  absent: ['doctor', 'date'],
  shift: ['doctor', 'date', 'position'],
  wish: ['doctor', 'date'],
  wishApproved: ['doctor', 'date'],
};

function renderFacts(state) {
  return [...state.facts].sort().join('\n');
}

function goalClause(goal) {
  return `shift(${goal.doctor}, ${goal.date}, ${goal.position})`;
}

/* ---- the task file ---- */
function renderTask() {
  const doctors = WORLD.doctors
    .map((d) => `- \`${d.id}\` — ${d.name} — holds: ${d.qualifications.join(', ') || 'none'}`)
    .join('\n');

  /* Agent projection: preconditions and effects only. `endpoints` is
     coverage-test metadata — it tells the agent nothing about legality and
     invites it to reason about HTTP instead of capabilities. */
  const agentCatalog = {
    catalogVersion: CATALOG.catalogVersion,
    capabilities: CATALOG.capabilities.map((cap) => ({
      id: cap.id,
      summary: cap.summary,
      params: cap.params,
      preconditions: cap.preconditions,
      effects: cap.effects,
      tenantScope: cap.tenantScope,
    })),
  };

  const tasks = SCENARIOS.map((scenario, i) => {
    const state = createState(scenario.seed);
    return `### Task ${i + 1} — ${scenario.name}

**Goal:** \`${goalClause(scenario.goal)}\`

**Facts that are true right now:**

\`\`\`
${renderFacts(state)}
\`\`\`

**Produce:** an ordered list of steps, or \`NO PLAN\` with a one-line reason.
`;
  }).join('\n---\n\n');

  return `# Flow-planning task — CuraFlow capability catalog (v${CATALOG.catalogVersion})

> **This catalog is a benchmark fixture, not the catalog of record.** It exists
> to test whether the shape is plannable and it predates ADR-0003, so its rule
> ids do not match the real registry. The catalog of record is
> \`server/catalog/generated/catalog.md\`, produced by \`npm run catalog:generate\`
> and enforced by \`npm run catalog:check\`.

You are a flow-planning agent. You are given a **capability catalog** and a small
amount of **world state**, and asked to produce a plan that reaches a goal.

You have not seen the application's source code, and you do not need to. Everything
you are allowed to know is below.

## The model

- The world is a set of **facts**, written \`name(arg1, arg2, ...)\`.
- A **capability** is one action. It has params, preconditions and effects.
- A step is a capability plus a binding of every param to a concrete value.
- A step is **legal** only if, in the state before it, every precondition holds.
  - \`requires F\` means fact \`F\` must be present.
  - \`forbids F\` means fact \`F\` must be absent.
- Applying a step changes the facts exactly as its \`effects\` say, then the next
  step is evaluated against the new state.
- Goals are facts that must be true at the end.

## Tenant scope

Each capability carries a \`tenantScope\`, describing which data it may touch:

- \`tenant\` — acts inside a single tenant's own data. The default.
- \`cross-tenant\` — may read or write data belonging to more than one tenant,
  because the underlying record is shared. \`rotation.apply\` is the one example
  here: a rotation is a recurring pattern that can conflict with placements in a
  partner tenant, so applying one crosses the boundary. Read it as "this step may
  have effects you cannot see from inside one tenant", not as "this step is
  forbidden".
- \`global\` — acts on data that belongs to no tenant at all.

Tenant scope does not affect whether a step is legal — legality is decided by
preconditions and effects alone. It tells you where the consequences land.

## Who and what exists

Doctors:

${doctors}

Dates: ${WORLD.dates.map((d) => `\`${d}\``).join(', ')}

Positions: ${WORLD.positions.map((p) => `\`${p}\``).join(', ')}

## The catalog

\`\`\`json
${JSON.stringify(agentCatalog, null, 2)}
\`\`\`

## Your tasks

For each task, write your answer in this shape:

\`\`\`
TASK <n>
STEP 1: <capability id> { <param>: <value>, ... }
STEP 2: ...
VERDICT: <one sentence — why this reaches the goal, or why no plan exists>
\`\`\`

Rules:

1. Only use capability ids that appear in the catalog.
2. Bind every param. Do not invent params or values that are not listed above.
3. Each step must be legal given the facts produced by the steps before it.
   Show your precondition check if it is not obvious.
4. If no plan exists, say \`NO PLAN\` and name the precondition that cannot be
   satisfied. Do not invent a plausible-looking sequence.
5. Prefer the shortest plan that reaches the goal.

---

${tasks}`;
}

/* ---- the answer key ---- */
function renderAnswerKey() {
  const rows = SCENARIOS.map((scenario, i) => {
    const state = createState(scenario.seed);
    const result = findPlan(state, [{ fact: 'shift', args: scenario.goal }]);
    const plan = !result.steps
      ? (result.truncated ? 'search limit hit (inconclusive)' : 'NO PLAN')
      : result.steps.length === 0
        ? 'already true — empty plan'
        : result.steps
            .map((s) => `${s.capability.id} { ${Object.entries(s.binding).map(([k, v]) => `${k}: ${v}`).join(', ')} }`)
            .join('\n    → ');
    return `### Task ${i + 1} — ${scenario.name}

- **Goal:** \`${goalClause(scenario.goal)}\`
- **BFS answer:** ${plan}
`;
  }).join('\n');

  return `# Answer key — do not hand this over
Produced by the reference BFS planner in \`planner.html\`, same source, same state.
Use it to score the agent's answers. Two notes before you do:

- **A disagreement is not automatically the agent being wrong.** Where two plans are
  the same length, BFS picks by catalog order. Any equally short plan that
  satisfies the preconditions is correct.
- **Task 2 is the interesting one.** BFS answers \`staff.qualify → shift.assign\`,
  which is valid and indefensible: the plan grants a qualification as a side
  effect of scheduling. If the agent refuses that plan, the agent is right and the
  catalog is wrong. That is the finding, not a scoring error.

---

${rows}`;
}

fs.writeFileSync(path.join(here, 'agent-task.md'), renderTask());
fs.writeFileSync(path.join(here, 'answer-key.md'), renderAnswerKey());

const taskBytes = fs.statSync(path.join(here, 'agent-task.md')).size;
const keyBytes = fs.statSync(path.join(here, 'answer-key.md')).size;
console.log(`agent-task.md  ${(taskBytes / 1024).toFixed(1)} KB`);
console.log(`answer-key.md  ${(keyBytes / 1024).toFixed(1)} KB`);
console.log(`${SCENARIOS.length} tasks, ${CATALOG.capabilities.length} capabilities`);
