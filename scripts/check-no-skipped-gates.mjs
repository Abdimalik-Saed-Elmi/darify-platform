#!/usr/bin/env node
// A SCRIPT THAT DOES NOT EXIST MUST NEVER DECIDE A VERDICT.
//
// ADR-053 says a cache must never decide a verdict, and scripts/check-no-cached-gates.mjs holds
// that line. This is the same fault one level over, and it was live: measured on 25 November 2026
// in the merged monorepo,
//
//     pnpm exec turbo run type-check --force   ->   exit 0, "7 successful, 7 total"
//
// and the seven were all in packages/*. Both applications were SKIPPED, because turbo.json declares
// `type-check` while apps/api and apps/web each declare a script called `typecheck`. So the CI step
// named "Type-check" was green over 1,015 api files and 1,596 web files having type-checked neither.
// `lint` was the same shape: apps/api declares no `lint` script at all, so the api was never linted.
//
// Turborepo does not treat that as an error - a package without the script is simply not in the run
// - and that is reasonable behaviour for a build tool and intolerable for a gate. `packages/tsconfig`
// genuinely has no tests; `apps/api` genuinely must be type-checked. The difference cannot be
// inferred, so it is DECLARED: scripts/gate-tasks.json carries `mustRun`, a map from gate task to
// the packages that have to really execute it.
//
//   node scripts/check-no-skipped-gates.mjs
//
// Exit 0 = every package named in `mustRun` really executes its task.
// Exit 1 = at least one is silently skipped.
// Exit 2 = the gate could not run. Never 0.
//
// The verdict is the exit code plus a JSON report on stdout, taken from `turbo run <task>
// --dry=json` - turbo's own plan, not a guess about package.json. Human lines go to stderr so no
// verdict is ever read out of prose or through a pipe.
import { readFileSync, readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const GATES = process.env.GATE_TASKS_JSON ?? resolve(HERE, "gate-tasks.json");

function cannotRun(why) {
  process.stdout.write(
    JSON.stringify({ gate: "no-skipped-gates", pass: false, ran: false, why }) + "\n",
  );
  process.stderr.write(`no-skipped-gates: CANNOT RUN - ${why}\n`);
  process.exit(2);
}

let gates;
try {
  gates = JSON.parse(readFileSync(GATES, "utf8"));
} catch (e) {
  cannotRun(`cannot read ${GATES}: ${e.message}`);
}

const appTasks = gates?.appGateTasks;
if (!Array.isArray(appTasks) || !appTasks.length)
  cannotRun(
    `${GATES} has no non-empty "appGateTasks" array, so nothing would be checked and this gate ` +
      `would pass by having nothing to say.`,
  );
const exempt = gates?.exemptApps ?? {};
if (typeof exempt !== "object" || Array.isArray(exempt))
  cannotRun(`${GATES} has an "exemptApps" that is not an object`);

/*
 * THE LIST OF APPLICATIONS IS DERIVED, NOT DECLARED. A hand-written list of packages is a list that
 * is right on the day it is written: an app added next month with no test script would be skipped by
 * turbo, absent from the list, and therefore green. So the members under apps/* are read from
 * pnpm-workspace.yaml and each one's name from its own package.json, and the gate refuses if it can
 * find none - "no applications" is the one answer that would make it vacuous.
 */
function appPackages() {
  let ws;
  try {
    ws = readFileSync(resolve(ROOT, "pnpm-workspace.yaml"), "utf8");
  } catch (e) {
    cannotRun(`cannot read pnpm-workspace.yaml: ${e.message}`);
  }
  // Only the globs matter, and only the ones under apps/. A YAML parser is not a dependency worth
  // adding for a list of quoted globs, but the shape IS asserted: if no apps/ glob is declared, the
  // workspace is not what this gate assumes and it refuses rather than finding zero applications.
  const globs = [...ws.matchAll(/^[ \t]*-[ \t]*["']?([^"'\r\n]+?)["']?[ \t]*$/gm)].map((m) =>
    m[1].trim(),
  );
  if (!globs.some((g) => g.startsWith("apps/")))
    cannotRun(
      `pnpm-workspace.yaml declares no apps/* glob (found: ${globs.join(", ") || "nothing"}), so ` +
        `this gate cannot tell which packages are applications`,
    );
  const dirs = readdirSync(resolve(ROOT, "apps"), { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);
  const out = [];
  for (const dir of dirs) {
    try {
      const pkg = JSON.parse(readFileSync(resolve(ROOT, "apps", dir, "package.json"), "utf8"));
      if (pkg?.name) out.push({ dir, name: pkg.name });
    } catch {
      /* a directory under apps/ with no readable package.json is not a workspace member */
    }
  }
  if (!out.length) cannotRun(`no readable package.json under apps/*, so there is nothing to check`);
  return out;
}

const apps = appPackages();
const entries = appTasks.map((t) => [t, apps]);

/** turbo's own plan for one task: package -> the command it would run. */
function plan(task) {
  let raw;
  try {
    raw = execFileSync("pnpm", ["exec", "turbo", "run", task, "--dry=json"], {
      cwd: ROOT,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      shell: process.platform === "win32", // pnpm is pnpm.CMD and cannot be spawned directly
    });
  } catch (e) {
    cannotRun(`\`turbo run ${task} --dry=json\` failed: ${e.message}`);
  }
  // turbo prints the JSON object; anything before it is progress noise.
  const at = raw.indexOf("{");
  if (at < 0) cannotRun(`\`turbo run ${task} --dry=json\` printed no JSON`);
  let parsed;
  try {
    parsed = JSON.parse(raw.slice(at));
  } catch (e) {
    cannotRun(`\`turbo run ${task} --dry=json\` printed unparseable JSON: ${e.message}`);
  }
  if (!Array.isArray(parsed?.tasks))
    cannotRun(`\`turbo run ${task} --dry=json\` has no tasks array`);
  /*
   * FILTER ON `t.task`, AND THIS COST A WRONG ANSWER BEFORE IT WAS WRITTEN DOWN.
   *
   * turbo.json gives the gate tasks `dependsOn: ["^build"]`, so the plan for ONE task also contains
   * the `build` tasks of every dependency. The first version of this function counted any live
   * command in the plan as "that package implements the requested task", and so reported
   * `@sukaan/tsconfig` and `@sukaan/eslint-config` as implementers of `lint` - which they are not;
   * neither has a lint script, and what was being counted was `@sukaan/eslint-config#build`.
   *
   * It happened to reach the right verdict about the two applications, because an app is nobody's
   * dependency and so never appears in the plan via `^build`. "Right by luck" is not a property to
   * leave in a gate: the moment one app depends on another, or a `dependsOn` changes, the luck ends
   * and the gate reports a task as running when it is not.
   */
  const byPackage = new Map();
  for (const t of parsed.tasks) {
    if (t.task !== task) continue; // a dependency's build is not this task
    const live = Boolean(t.command) && t.command !== "<NONEXISTENT>";
    byPackage.set(t.package, (byPackage.get(t.package) ?? false) || live);
  }
  return byPackage;
}

const problems = [];
const checked = [];

const exemptions = [];

for (const [task, packages] of entries) {
  const byPackage = plan(task);
  for (const { dir, name: pkg } of packages) {
    const reason = exempt?.[task]?.[pkg];
    if (typeof reason === "string" && reason.trim().length >= 40) {
      exemptions.push({ task, package: pkg, dir, reason: reason.trim() });
      continue;
    }
    if (reason !== undefined) {
      problems.push({
        task,
        package: pkg,
        kind: "exemption-without-a-reason",
        detail:
          `exemptApps["${task}"]["${pkg}"] exists but carries no reason worth the name. An ` +
          `exemption is a decision somebody has to be able to disagree with, so it has to say why.`,
      });
      continue;
    }
    if (!byPackage.has(pkg)) {
      problems.push({
        task,
        package: pkg,
        kind: "not-in-plan",
        detail:
          `turbo's plan for "${task}" does not mention package "${pkg}" at all. Either the package ` +
          `name is wrong in gate-tasks.json, or it is not a workspace member.`,
      });
      continue;
    }
    if (!byPackage.get(pkg)) {
      problems.push({
        task,
        package: pkg,
        kind: "silently-skipped",
        detail:
          `"${pkg}" has no "${task}" script, so turbo skips it and the task still exits 0. A gate ` +
          `that is green because it ran nothing is worse than a gate that is red.`,
      });
      continue;
    }
    checked.push(`${pkg}#${task}`);
  }
}

/*
 * RULE 2: NO DECLARED GATE TASK MAY MATCH NOTHING.
 *
 * `gateTasks` is the declared list of turbo tasks whose result is a VERDICT, and
 * check-no-cached-gates.mjs already requires each of them to carry `cache: false`. An uncached task
 * that no package implements is still a decoration that looks like a gate: `turbo run <it>` exits 0
 * having matched nothing. Measured 25 November 2026, six of the nine `gate:*` tasks were in exactly
 * that state. So each one must have at least one real implementer, or be exempt with a reason.
 */
const vacuous = [];
for (const task of gates.gateTasks ?? []) {
  const reason = exempt?.[task]?.["*"];
  if (typeof reason === "string" && reason.trim().length >= 40) {
    exemptions.push({ task, package: "*", reason: reason.trim() });
    continue;
  }
  /*
   * `//#task` IS A turbo.json KEY, NOT A CLI ARGUMENT - and the first version of this rule reported
   * `//#prove:no-cached-gates` as vacuous because of it. Measured:
   *
   *   $ turbo run '//#prove:no-cached-gates' --dry=json
   *     x Missing tasks in project
   *     `->   x Could not find package `/` in project
   *
   * The `//#` prefix scopes a task DEFINITION to the root package; the task is invoked by its bare
   * name, and the root package appears in the plan as `//`. The root's package.json really does
   * declare `prove:no-cached-gates`, so the task was implemented all along and this gate was wrong
   * about it. A false positive in a gate is as bad as a false negative: it trains a reader to
   * discount the output, which is how a real finding gets skipped.
   */
  const rootScoped = task.startsWith("//#");
  const probe = rootScoped ? task.slice(3) : task;
  const byPackage = plan(probe);
  let implementers = [...byPackage.entries()].filter(([, live]) => live).map(([pkg]) => pkg);
  // A root-scoped task is only implemented if the ROOT implements it; another package having a
  // script of the same name would not make `//#task` run.
  if (rootScoped) implementers = implementers.filter((pkg) => pkg === "//");
  if (!implementers.length) {
    problems.push({
      task,
      package: null,
      kind: "vacuous-gate-task",
      detail:
        `"${task}" is declared a gate task but NO package implements it, so \`turbo run ${task}\` ` +
        `exits 0 having matched nothing. Wire it to a package, exempt it with a reason under ` +
        `exemptApps["${task}"]["*"], or remove it from turbo.json - a gate that matches nothing is ` +
        `not a gate.`,
    });
  } else {
    vacuous.push(`${task} -> ${implementers.join(", ")}`);
  }
}

const pass = problems.length === 0;
process.stdout.write(
  JSON.stringify(
    {
      gate: "no-skipped-gates",
      pass,
      ran: true,
      declared: entries.length,
      checked,
      gateTasksWithImplementers: vacuous,
      exemptions,
      problems,
    },
    null,
    2,
  ) + "\n",
);
process.stderr.write(
  pass
    ? `no-skipped-gates: PASS - ${checked.length} declared task(s) really execute: ${checked.join(", ")}\n`
    : `no-skipped-gates: FAIL - ${problems.length} declared task(s) do not run:\n` +
        problems.map((p) => `  ${p.package ?? "-"}#${p.task}: ${p.detail}`).join("\n") +
        "\n",
);
process.exit(pass ? 0 : 1);
