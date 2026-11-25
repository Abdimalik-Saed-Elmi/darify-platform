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
// THAT WAS RULES 1 AND 2, AND THEY PROVED LESS THAN THEIR NAME SAID. "Really executes" was read
// from turbo's plan: the package has a script of that name. `frontend#lint` had one - `next lint`,
// a subcommand Next.js 16 removed - and passed this gate for as long as the gate existed while
// ending at once, having linted nothing. A rule's reach is a measurement, and this one's reach
// stopped at "a command is declared".
//
// RULE 3 (stated in full beside its code, below) starts every live gate task with
// scripts/gate-evidence-probe.cjs preloaded into every Node process in its tree, and requires that
// tree to open, read or load at least ONE of its own package's source files. Exit 0 with none is
// "ran, and checked nothing".
//
// WHY THAT MECHANISM AND NOT THE OTHER TWO THAT WERE ON THE TABLE.
//   - Asking each tool for its own count (`eslint -f json`, `tsc --listFiles`) reaches only a task
//     whose command IS that tool. Counted from turbo's plan on 25 November 2026: 8 of the 24 live
//     gate tasks are `node <a script of ours>` and 3 are `node --test <file>`; 11 of 24 would have
//     been out of reach on the day it was written - `node harness/lint-ratchet.mjs`, the script
//     that replaced `next lint`, among them - and each tool's report format would have been a
//     table to maintain.
//   - Proving the subcommand is still supported means knowing, per tool, what an unsupported one
//     looks like - and the fault being closed is a CLI that answered an unsupported subcommand with
//     exit 0.
//   So the measurement is taken one level down, where every Node tool is the same thing: which
//   files did the process tree touch. It needs no table of tools, versions or subcommands. A removed
//   subcommand and a wrapper that returns on its first line read identically - exit 0, nothing
//   touched - and scripts/prove-no-skipped-gates.mjs plants exactly those two.
//
// THE REACH OF RULE 3, MEASURED - not what it is meant to cover, what it did. 25 November 2026, a
// clean clone of 54918df9 after `pnpm install --frozen-lockfile`, Windows, Node 22.13:
//
//   EVALUATED: 24 of 24. The population is every (package, task) turbo plans a live command for,
//   over appGateTasks and gateTasks: 7 in the two applications, 16 in packages/*, and the root's
//   prove:no-cached-gates. All 24 touched a source file; none was "could not tell".
//
//   WHAT "TOUCHED A SOURCE FILE" ESTABLISHED, which is less than it sounds. Each task is stopped at
//   its FIRST source file, so the fact on record is one file, not a count of what a full run reads.
//   For 16 of the 24 that file was the tool's own configuration (eslint.config.mjs x4, a tsconfig
//   x10, a vitest config x2). For 8 it was a file the task exists to check (the configs the two
//   validate.mjs tasks import or parse x4, a test file x3, turbo.json x1). So this rule separates a
//   task that is dead on arrival from one that has engaged with its project. It does NOT measure
//   how much was checked: a tool that reads its configuration and then matches zero files clears
//   it. That would take running each task to completion, which is the gate itself, run twice.
//
//   WHAT IT CANNOT REACH, and how much of the tree that is today:
//   - A gate that is not in turbo's plan. 9 of the 13 declared `gateTasks` (every `gate:*`) have no
//     implementer and are exempt under rule 2, and one application task (skyproperty-backend#lint)
//     is exempt under rule 1: there is no command to start. Those nine are invoked by CI directly,
//     outside turbo, and NOTHING in this file looks at them.
//   - A read that does not go through Node's `fs` or module loader: a native binary, a Go or Rust
//     toolchain. A task with no Node process in it is "could not tell" (exit 2), never a pass - 0 of
//     24 today. In a task that mixes the two, only the Node half is seen.
//   - The second half of `a && b`. The task is stopped when `a` touches a file, so `b` never
//     starts: 2 of 24 today (`node scripts/suite-shards.js && npm run -s test:business-day` and
//     `tsc && tsc-alias`), and in both a dead `b` would pass.
//   - An entry script reached through a package runner. "A process's own entry script is not
//     evidence" holds for a process the command line starts; behind `npm run x` or `npx x` the
//     script is a child and loading it counts. 0 of 24 start that way today.
//   - Linux, on the real tree. The mechanics (process groups, the `sh` shim, NODE_OPTIONS) were run
//     on Linux only against a two-application stand-in repository with a stand-in for turbo's plan,
//     where all nine prover cases passed. The 24-of-24 above is a Windows measurement.
//
// WHAT IT COSTS, because a gate that doubles a CI run gets switched off: the 24 tasks are started
// three at a time and stopped at their first file. Measured on the same clone, the whole check took
// 32-43 s against 21 s before this rule existed, and the prover 275 s for 8 runs of the check
// against 94 s for 5. That is the price: this check roughly doubles and its prover roughly triples.
//
//   node scripts/check-no-skipped-gates.mjs
//
// Exit 0 = every application really executes each gate task (or is exempt with a reason), every
//          declared gate task has an implementer, and every live gate task touched a source file.
// Exit 1 = at least one is silently skipped, vacuous, or ran and checked nothing.
// Exit 2 = the gate could not run, OR rule 3 could not be evaluated for some task - no instrumented
//          process, a non-zero exit before any source file, a timeout. Never 0 and never 1: "it
//          checked nothing" and "I could not tell" are different answers.
//
// The verdict is the exit code plus a JSON report on stdout whose `verdict` field says the same
// thing ("pass" / "fail" / "could-not-tell"). Rules 1 and 2 take it from `turbo run <task>
// --dry=json` - turbo's own plan, not a guess about package.json - and rule 3 from the lines the
// probe writes, never from what a task prints. Human lines go to stderr so no verdict is ever read
// out of prose or through a pipe.
import { readFileSync, readdirSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { execFileSync, spawn } from "node:child_process";
import { resolve, dirname, join, relative, sep, delimiter } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const GATES = process.env.GATE_TASKS_JSON ?? resolve(HERE, "gate-tasks.json");

function cannotRun(why) {
  process.stdout.write(
    JSON.stringify({
      gate: "no-skipped-gates",
      verdict: "could-not-tell",
      pass: false,
      ran: false,
      why,
    }) + "\n",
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

/** turbo's own plan for one task: package -> whether it has a live command for it. */
const plans = new Map(); // task -> { byPackage, live }, so one run asks turbo once per task
function plan(task) {
  return planOf(task).byPackage;
}
function planOf(task) {
  if (plans.has(task)) return plans.get(task);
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
  const live = []; // what rule 3 starts: the command turbo would run, in the directory it would
  for (const t of parsed.tasks) {
    if (t.task !== task) continue; // a dependency's build is not this task
    const isLive = Boolean(t.command) && t.command !== "<NONEXISTENT>";
    byPackage.set(t.package, (byPackage.get(t.package) ?? false) || isLive);
    if (isLive)
      live.push({ task, package: t.package, directory: t.directory ?? "", command: t.command });
  }
  const out = { byPackage, live };
  plans.set(task, out);
  return out;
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

/*
 * RULE 3: A TASK THAT RAN MUST SHOW IT CHECKED SOMETHING.
 *
 * Rules 1 and 2 read turbo's PLAN, and a plan says a command exists, not that it does anything.
 * `frontend#lint` was `next lint`, a subcommand Next.js 16 removed: `next` took `lint` for a
 * directory and the task ended at once. It was in the plan with a live command, so rule 1 counted it
 * as "really executes" - correctly, and uselessly. So every live task is now STARTED, with
 * scripts/gate-evidence-probe.cjs preloaded into every Node process in its tree, and the question
 * asked of it is a count: how many of its package's source files did that tree open, read or load?
 *
 *   source files  = `git ls-files --cached --others --exclude-standard` under the package's
 *                   directory - what git tracks plus what it would track, so an application that
 *                   has not been committed yet is still measured - minus `package.json` and
 *                   `.npmrc`, which a package runner reads before it runs ANY script, a dead one
 *                   included. (Measured, not supposed: with only package.json set aside, the first
 *                   file `frontend#lint` was seen to touch was apps/web/.npmrc, read by npm.)
 *   not evidence  = the entry script of a process the task's own command line started. `node
 *                   harness/x.mjs` loading x.mjs is the task starting, not the task checking.
 *
 * One such file is the floor, and the task is stopped the moment it clears it: this rule asks
 * whether the task is alive, and running a whole build to learn that would cost a second CI run.
 *
 * THREE ANSWERS, AND THEY ARE NOT ALLOWED TO BLUR:
 *   checked           - at least one source file was touched.
 *   checked nothing   - the command EXITED 0, at least one instrumented process existed to have been
 *                       watched, and no source file was touched. That is `next lint`. Exit 1.
 *   could not tell    - no instrumented process ever started (so nothing was watching); or the
 *                       command exited non-zero before touching a source file (it is not runnable
 *                       here, or it is red in its own right, and either way it did not go green over
 *                       nothing); or it outlived the time limit without doing either. Exit 2.
 * "It read nothing" and "I could not see whether it read anything" are different facts, and a gate
 * that folds the second into the first either accuses a working task or passes a dead one.
 */
const PROBE = resolve(HERE, "gate-evidence-probe.cjs");
const EVIDENCE_TIMEOUT_MS = Number(process.env.GATE_EVIDENCE_TIMEOUT_MS ?? 180_000);
const EVIDENCE_CONCURRENCY = Math.max(1, Number(process.env.GATE_EVIDENCE_CONCURRENCY ?? 3) || 3);
const fold = (p) => (process.platform === "win32" ? p.toLowerCase() : p);
const fromRoot = (p) => relative(ROOT, p).split(sep).join("/");

if (!existsSync(PROBE)) cannotRun(`the evidence probe is missing: ${PROBE}`);

/** The package's source files, as absolute folded paths. */
function sourceFiles(directory) {
  let raw;
  try {
    raw = execFileSync(
      "git",
      ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", directory || "."],
      { cwd: ROOT, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 },
    );
  } catch (e) {
    cannotRun(`\`git ls-files\` failed for "${directory || "."}": ${e.message}`);
  }
  const out = new Set();
  for (const rel of raw.split(String.fromCharCode(0))) {
    const name = rel.slice(rel.lastIndexOf("/") + 1);
    if (!rel || name === "package.json" || name === ".npmrc") continue; // read to run any script
    out.add(fold(resolve(ROOT, rel)));
  }
  return out;
}

/** Start one task's command, watch what its process tree touches, stop it at the first source file. */
function measure({ task, package: pkg, directory, command }) {
  return new Promise((done) => {
    const cwd = resolve(ROOT, directory);
    const sources = sourceFiles(directory);
    const evidenceDir = mkdtempSync(join(tmpdir(), "gate-evidence-"));
    const base = { task, package: pkg, command, sourceFiles: sources.size };

    const env = { ...process.env };
    delete env.GATE_EVIDENCE_DEPTH;
    delete env.GATE_EVIDENCE_SELF;
    env.GATE_EVIDENCE_DIR = evidenceDir;
    env.GATE_EVIDENCE_PKG = cwd;
    env.NODE_OPTIONS =
      `${process.env.NODE_OPTIONS ?? ""} --require "${PROBE.split(sep).join("/")}"`.trim();
    // The script runs with the same two bin directories its package manager would give it.
    const pathKey = Object.keys(env).find((k) => k.toUpperCase() === "PATH") ?? "PATH";
    env[pathKey] = [
      resolve(cwd, "node_modules", ".bin"),
      resolve(ROOT, "node_modules", ".bin"),
      env[pathKey] ?? "",
    ].join(delimiter);

    /** Read every line the probes have written so far. A half-written line is simply not there yet. */
    const read = () => {
      const pids = new Set();
      let hit = null;
      let names = [];
      try {
        names = readdirSync(evidenceDir);
      } catch {
        /* the directory is gone only after this task is settled */
      }
      for (const name of names) {
        let text = "";
        try {
          text = readFileSync(join(evidenceDir, name), "utf8");
        } catch {
          continue;
        }
        for (const line of text.split("\n")) {
          if (!line) continue;
          let r;
          try {
            r = JSON.parse(line);
          } catch {
            continue;
          }
          if (r.alive) {
            pids.add(r.pid);
            continue;
          }
          if (typeof r.file !== "string") continue;
          const f = fold(resolve(r.file));
          if (!sources.has(f)) continue;
          if (r.depth === 0 && r.entry && fold(resolve(r.entry)) === f) continue; // its own entry script
          hit ??= r.file;
        }
      }
      return { instrumented: pids.size, hit };
    };

    let settled = false;
    let stopped = null;
    let timer = null;
    let stderrTail = "";
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearInterval(timer);
      rmSync(evidenceDir, { recursive: true, force: true });
      done({ ...base, ...result });
    };

    let child;
    try {
      child = spawn(command, {
        cwd,
        env,
        shell: true, // the command is a package.json script: `a && b` is the shell's to run
        stdio: ["ignore", "ignore", "pipe"],
        detached: process.platform !== "win32", // its own process group, so the whole tree can be stopped
        windowsHide: true,
      });
    } catch (e) {
      finish({ status: "could-not-tell", why: `the command could not be started: ${e.message}` });
      return;
    }
    child.stderr.on("data", (d) => {
      stderrTail = (stderrTail + d).slice(-1200);
    });

    const stopTree = () => {
      try {
        if (process.platform === "win32")
          execFileSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
        else process.kill(-child.pid, "SIGKILL");
      } catch {
        /* it had already gone */
      }
      setTimeout(() => finish(stopped), 5_000).unref(); // if a stray grandchild keeps the pipe open
    };

    const started = Date.now();
    timer = setInterval(() => {
      if (stopped || settled) return;
      const { hit } = read();
      if (hit) {
        stopped = { status: "checked", file: fromRoot(hit), stoppedAtFirstSourceFile: true };
        stopTree();
      } else if (Date.now() - started > EVIDENCE_TIMEOUT_MS) {
        stopped = {
          status: "could-not-tell",
          why:
            `after ${Math.round(EVIDENCE_TIMEOUT_MS / 1000)}s it had neither touched a source file ` +
            `nor exited, so it was stopped without an answer`,
        };
        stopTree();
      }
    }, 100);

    child.on("error", (e) =>
      finish({ status: "could-not-tell", why: `the command could not be started: ${e.message}` }),
    );
    child.on("close", (code, signal) => {
      if (stopped) return finish(stopped);
      const { instrumented, hit } = read();
      if (hit) return finish({ status: "checked", file: fromRoot(hit), exit: code });
      if (code !== 0)
        return finish({
          status: "could-not-tell",
          exit: code ?? signal,
          why:
            `it exited ${code ?? signal} before touching a source file: it is not runnable here, or ` +
            `it is red in its own right. Either way it did not go green over nothing, and this rule ` +
            `cannot say what it would have read.`,
          stderrTail: stderrTail.trim(),
        });
      if (!instrumented)
        return finish({
          status: "could-not-tell",
          exit: 0,
          why:
            `it exited 0 and no Node process in it ever loaded the probe, so nothing was watching: ` +
            `the command is not Node, or it starts Node in a way that drops NODE_OPTIONS.`,
        });
      return finish({ status: "checked-nothing", exit: 0, instrumented });
    });
  });
}

// THE POPULATION IS DERIVED TOO: every (package, task) turbo's plan gives a live command for, across
// the application gate tasks and the declared gate tasks. Nothing here is a list somebody keeps.
const population = [];
{
  const seen = new Set();
  for (const task of new Set([...appTasks, ...(gates.gateTasks ?? [])])) {
    const all = exempt?.[task]?.["*"];
    if (typeof all === "string" && all.trim().length >= 40) continue; // declared vacuous: rule 2 holds it
    const rootScoped = task.startsWith("//#");
    for (const t of planOf(rootScoped ? task.slice(3) : task).live) {
      if (rootScoped && t.package !== "//") continue;
      const id = `${t.package}#${t.task}`;
      if (seen.has(id)) continue;
      seen.add(id);
      population.push(t);
    }
  }
}

const measured = new Array(population.length);
{
  let next = 0;
  const worker = async () => {
    while (next < population.length) {
      const i = next++;
      measured[i] = await measure(population[i]);
    }
  };
  await Promise.all(Array.from({ length: EVIDENCE_CONCURRENCY }, worker));
}

const evidence = [];
const couldNotTell = [];
for (const m of measured) {
  const id = `${m.package}#${m.task}`;
  if (m.status === "checked") {
    evidence.push({ id, file: m.file, command: m.command, sourceFiles: m.sourceFiles });
  } else if (m.status === "checked-nothing") {
    problems.push({
      task: m.task,
      package: m.package,
      kind: "ran-but-checked-nothing",
      detail:
        `"${m.package}" runs \`${m.command}\` for "${m.task}", and it exited 0 having touched NONE of ` +
        `the package's ${m.sourceFiles} source file(s) - ${m.instrumented} instrumented process(es) ` +
        `were watched and not one opened, read or loaded a file the task is a gate over. A task ` +
        `that is green without reading anything has checked nothing.`,
    });
  } else {
    couldNotTell.push({
      id,
      task: m.task,
      package: m.package,
      command: m.command,
      why: m.why,
      ...(m.exit !== undefined ? { exit: m.exit } : {}),
      ...(m.stderrTail ? { stderrTail: m.stderrTail } : {}),
    });
  }
}

/*
 * THE VERDICT HAS THREE VALUES, AND THE EXIT CODE AND THE JSON SAY THE SAME ONE.
 *   "pass" = exit 0,  "fail" = exit 1,  "could-not-tell" = exit 2.
 * "Could not tell" outranks "fail": a run that could not measure every task must not be read as a
 * complete list of what is wrong, so it exits 2 - never 0, never 1 - and still prints every problem
 * it DID establish.
 */
const verdict = couldNotTell.length ? "could-not-tell" : problems.length ? "fail" : "pass";
const pass = verdict === "pass";
process.stdout.write(
  JSON.stringify(
    {
      gate: "no-skipped-gates",
      verdict,
      pass,
      ran: verdict !== "could-not-tell",
      ...(couldNotTell.length
        ? {
            why:
              `rule 3 could not be evaluated for ${couldNotTell.length} of ${population.length} ` +
              `task(s): ${couldNotTell.map((c) => c.id).join(", ")}`,
          }
        : {}),
      declared: entries.length,
      checked,
      gateTasksWithImplementers: vacuous,
      evidenceRule: {
        population: population.length,
        checkedSomething: evidence.length,
        checkedNothing: problems.filter((p) => p.kind === "ran-but-checked-nothing").length,
        couldNotTell: couldNotTell.length,
      },
      evidence,
      couldNotTell,
      exemptions,
      problems,
    },
    null,
    2,
  ) + "\n",
);
const lines = [];
if (problems.length)
  lines.push(
    `${problems.length} problem(s):`,
    ...problems.map((p) => `  ${p.package ?? "-"}#${p.task} [${p.kind}]: ${p.detail}`),
  );
if (couldNotTell.length)
  lines.push(
    `rule 3 could not be evaluated for ${couldNotTell.length} of ${population.length} task(s):`,
    ...couldNotTell.map((c) => `  ${c.id} (\`${c.command}\`): ${c.why}`),
  );
process.stderr.write(
  verdict === "pass"
    ? `no-skipped-gates: PASS - ${checked.length} declared task(s) really execute: ${checked.join(", ")}; ` +
        `and ${evidence.length} of ${population.length} live gate task(s) touched a source file\n`
    : `no-skipped-gates: ${verdict === "fail" ? "FAIL" : "CANNOT TELL"} - ${lines.join("\n")}\n`,
);
process.exit(verdict === "pass" ? 0 : verdict === "fail" ? 1 : 2);
