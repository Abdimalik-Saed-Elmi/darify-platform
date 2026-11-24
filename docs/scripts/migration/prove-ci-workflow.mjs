#!/usr/bin/env node
// prove-ci-workflow.mjs - the structural gate over the CI workflow, with its plants.
//
// What this can and cannot prove, said plainly first:
//
//   IT CANNOT prove that "a deliberately broken commit reddens the workflow" (ticket 12's last
//   criterion). That is a claim about GitHub Actions, and only a push to GitHub can measure it.
//   Nothing here runs a workflow.
//
//   IT CAN prove the structural claims the workflow file itself makes, every one of which has
//   already cost this project a day somewhere: that the checkout is not shallow, that lint,
//   type-check, test and build are four separate steps, that no verdict is read through a pipe,
//   that Python's version is pinned exactly, that the gate runs carry --force, that paths-ignore
//   ignores documentation WITHOUT ignoring the two gates that live under docs/, that Postgres is
//   16 and that the mongod is a replica set.
//
// Each check is a sentence, and --prove plants a violation of each sentence in a copy of the file
// and requires the check to redden on it, naming the check that failed.
//
// Exit 0 = every check passes (or, with --prove, every plant was caught too).
// Exit 1 = a check failed, or a plant was not caught.
// Exit 2 = the gate could not run. Never 0.
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_WORKFLOW = resolve(HERE, "skeleton/.github/workflows/ci.yml");

const args = process.argv.slice(2);
const PROVE = args.includes("--prove");
const fileArgIndex = args.indexOf("--workflow");
const WORKFLOW = fileArgIndex >= 0 ? args[fileArgIndex + 1] : (process.env.CI_WORKFLOW ?? DEFAULT_WORKFLOW);

function cannotRun(why) {
  process.stdout.write(JSON.stringify({ gate: "ci-workflow-structure", pass: false, ran: false, why }) + "\n");
  process.stderr.write(`prove-ci-workflow: CANNOT RUN - ${why}\n`);
  process.exit(2);
}

let text;
try {
  text = readFileSync(WORKFLOW, "utf8");
} catch (e) {
  cannotRun(`cannot read ${WORKFLOW}: ${e.message}`);
}
if (text.trim() === "") cannotRun(`${WORKFLOW} is empty`);

// The workflow explains itself in comments that NAME the very things it forbids ("NOT
// fetch-depth: 2"), and a gate that reads its own warning label as a violation is a gate nobody
// will trust. So every scan below reads the file with its comments removed. The one assumption
// this makes is that no YAML scalar in the file contains a `#`; the gate would read such a value
// as a comment, which is why it is stated here rather than discovered later.
const RAW = text;
text = RAW.split(/\r?\n/)
  .map((l) => l.replace(/(^|\s)#.*$/, ""))
  .join("\n");
if (/#/.test(text)) cannotRun("a '#' survived comment stripping; the scans below would be unreliable");

// The `run:` step bodies, so a check can ask whether a VERDICT is read through a pipe without
// tripping over a pipe in a comment or in a YAML block of its own.
function runBlocks(src) {
  const out = [];
  const lines = src.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const m = /^(\s*)(?:- )?run:\s*(\|-?|>-?)?\s*(.*)$/.exec(lines[i]);
    if (!m) continue;
    const indent = m[1].length + (lines[i].includes("- run:") ? 2 : 0);
    const body = [];
    if (m[3]) body.push(m[3]);
    if (m[2]) {
      for (let j = i + 1; j < lines.length; j++) {
        if (lines[j].trim() === "") { body.push(""); continue; }
        const lead = lines[j].length - lines[j].trimStart().length;
        if (lead <= indent) break;
        body.push(lines[j].trim());
        i = j;
      }
    }
    out.push(body.join("\n"));
  }
  return out;
}

const blocks = runBlocks(text);
const noComment = (s) => s.split("\n").filter((l) => !l.trimStart().startsWith("#")).join("\n");

const checks = [
  {
    id: "not-shallow",
    claim: "the checkout is not shallow: no fetch-depth other than 0, because a shallow clone starves the diff guard's base ref",
    run: () => {
      const m = [...text.matchAll(/fetch-depth:\s*([0-9]+)/g)].map((x) => x[1]);
      if (m.length === 0) return "actions/checkout is used without fetch-depth, so the default depth of 1 applies";
      const bad = m.filter((d) => d !== "0");
      return bad.length ? `fetch-depth: ${bad.join(", ")} found; only 0 is allowed` : null;
    },
  },
  {
    id: "four-separate-steps",
    claim: "lint, type-check, test and build are four separate steps, each owning its own exit code",
    run: () => {
      const want = ["lint", "type-check", "test", "build"];
      const missing = want.filter((t) => !blocks.some((b) => new RegExp(`turbo run ${t}(\\s|$)`).test(noComment(b))));
      if (missing.length) return `no separate step runs: ${missing.join(", ")}`;
      const combined = blocks.find((b) => {
        const c = noComment(b);
        return want.filter((t) => new RegExp(`turbo run [^\\n]*\\b${t}\\b`).test(c)).length > 1;
      });
      return combined ? `one step runs more than one of them: ${combined.split("\n")[0]}` : null;
    },
  },
  {
    id: "no-verdict-through-a-pipe",
    claim: "no step that produces a verdict pipes it anywhere: the exit code belongs to the last command",
    run: () => {
      for (const b of blocks) {
        const body = noComment(b);
        if (!/turbo run|check\.py|prove-|check-no-cached|psql|mongosh/.test(body)) continue;
        for (const line of body.split("\n")) {
          const l = line.trim();
          if (l.startsWith("#") || l === "") continue;
          if (!/turbo run|check\.py|prove-|check-no-cached/.test(l)) continue;
          // `|` outside quotes, and not `||`
          const stripped = l.replace(/'[^']*'/g, "").replace(/"[^"]*"/g, "");
          if (/(^|[^|])\|([^|]|$)/.test(stripped)) return `a verdict is piped: ${l}`;
        }
      }
      return null;
    },
  },
  {
    id: "python-pinned-exactly",
    claim: "Python's version is pinned to an exact patch release, because one gate is Python until ticket 34 and an undeclared toolchain is the two-machines fault",
    run: () => {
      if (!/actions\/setup-python/.test(text)) return "actions/setup-python is not used at all";
      const m = /PYTHON_VERSION:\s*"?([0-9][0-9.]*)"?/.exec(text);
      if (!m) return "no PYTHON_VERSION is declared";
      if (!/^\d+\.\d+\.\d+$/.test(m[1])) return `PYTHON_VERSION is "${m[1]}", which is not an exact patch version`;
      if (!blocks.some((b) => /money-verdicts/.test(b))) return "nothing in the workflow runs the Python money-verdicts gate";
      return null;
    },
  },
  {
    id: "gates-forced",
    claim: "every gate task run carries --force, so a Turborepo cache can never decide a verdict",
    run: () => {
      const gateRuns = [];
      for (const b of blocks) {
        for (const l of noComment(b).split("\n")) {
          const m = /turbo run ([a-z: -]+)/.exec(l.trim());
          if (m) gateRuns.push({ line: l.trim(), tasks: m[1] });
        }
      }
      if (gateRuns.length === 0) return "no turbo run step was found at all";
      const unforced = gateRuns.filter(
        (g) => /\b(lint|type-check|test)\b/.test(g.tasks) && !/--force/.test(g.line),
      );
      return unforced.length ? `a gate task runs without --force: ${unforced[0].line}` : null;
    },
  },
  {
    id: "paths-ignore-keeps-the-gates",
    claim: "paths-ignore skips documentation-only pushes but never ignores a path that holds a gate: docs/scripts/** must still trigger the workflow",
    run: () => {
      if (!/paths-ignore:/.test(text)) return "no paths-ignore is declared, so every documentation commit runs the full workflow";
      const patterns = [...text.matchAll(/^\s*-\s+"([^"]+)"\s*$/gm)]
        .map((m) => m[1])
        .filter((p) => p.includes("*") || p.includes("/"));
      // Anything that would swallow docs/scripts/money-verdicts/check.py is a fault.
      const gatePaths = ["docs/scripts/money-verdicts/check.py", "docs/scripts/owner-loop/queue-has-next.ps1"];
      const toRe = (glob) =>
        new RegExp(
          "^" +
            glob
              .replace(/[.+^${}()|[\]\\]/g, "\\$&")
              .replace(/\*\*\//g, "(.*/)?")
              .replace(/\*\*/g, ".*")
              .replace(/(?<!\.)\*/g, "[^/]*") +
            "$",
        );
      for (const p of patterns) {
        for (const g of gatePaths) {
          if (toRe(p).test(g)) return `paths-ignore pattern "${p}" would skip CI on a change to the gate ${g}`;
        }
      }
      return null;
    },
  },
  {
    id: "real-postgres-16",
    claim: "the database is a real PostgreSQL 16 service, and the workflow proves the server really is 16 before it trusts the run",
    run: () => {
      if (!/image:\s*postgres:16\b/.test(text)) return "no postgres:16 service image is declared";
      if (!blocks.some((b) => /SHOW server_version/i.test(b))) return "the workflow never checks the server's own version";
      if (!blocks.some((b) => /migrate deploy|\.sql/.test(b))) return "no step applies migrations or SQL against it";
      return null;
    },
  },
  {
    id: "mongod-replica-set",
    claim: "mongod runs as a replica set, which the old suites need until P3 lands",
    run: () => {
      if (!/--replSet/.test(text)) return "mongod is never started with --replSet";
      if (!/rs\.initiate/.test(text)) return "the replica set is never initiated";
      if (!/isWritablePrimary/.test(text)) return "nothing waits for the set to have a writable primary";
      return null;
    },
  },
  {
    id: "frozen-lockfile",
    claim: "dependencies install from a frozen lockfile on Node 22 with pnpm 9",
    run: () => {
      if (!/pnpm install --frozen-lockfile/.test(text)) return "pnpm install does not use --frozen-lockfile";
      if (!/NODE_VERSION:\s*"?22/.test(text)) return "Node 22 is not declared";
      if (!/PNPM_VERSION:\s*"?9\./.test(text)) return "pnpm 9 is not declared";
      return null;
    },
  },
];

function evaluate() {
  const failures = [];
  for (const c of checks) {
    let why;
    try {
      why = c.run();
    } catch (e) {
      why = `the check itself threw: ${e.message}`;
    }
    if (why) failures.push({ check: c.id, claim: c.claim, why });
  }
  return failures;
}

const failures = evaluate();
const pass = failures.length === 0;
for (const f of failures) process.stderr.write(`prove-ci-workflow: ${f.check}: ${f.why}\n`);
process.stderr.write(
  `prove-ci-workflow: ${pass ? "PASS" : "FAIL"} - ${checks.length - failures.length}/${checks.length} structural claims true for ${WORKFLOW}\n`,
);

if (!PROVE) {
  process.stdout.write(
    JSON.stringify({ gate: "ci-workflow-structure", pass, ran: true, workflow: WORKFLOW, checks: checks.length, failures }, null, 2) + "\n",
  );
  process.exit(pass ? 0 : 1);
}

// ----------------------------------------------------------------------------- the plants
if (!pass) {
  process.stdout.write(JSON.stringify({ prover: "ci-workflow-structure", pass: false, why: "the real workflow is already red; fix it before trusting a plant", failures }, null, 2) + "\n");
  process.exit(1);
}

// Each plant breaks exactly the sentence its check states, in a copy of the file, and the check
// that must redden is named. A plant that does not change the file is reported as a plant that
// did not land, never as a guard that held.
const plants = [
  ["fetch-depth: 0 changed to the archive's fetch-depth: 2", "not-shallow", (s) => s.replace("fetch-depth: 0", "fetch-depth: 2")],
  ["lint and type-check folded into one step", "four-separate-steps", (s) => s.replace("pnpm exec turbo run lint --force", "pnpm exec turbo run lint type-check --force")],
  ["the test verdict read through a pipe into tee", "no-verdict-through-a-pipe", (s) => s.replace("run: pnpm exec turbo run test --force", "run: pnpm exec turbo run test --force | tee test.log")],
  ["Python pinned to a minor version instead of a patch", "python-pinned-exactly", (s) => s.replace(/PYTHON_VERSION: "3\.14\.7"/, 'PYTHON_VERSION: "3.14"')],
  ["--force dropped from the test gate", "gates-forced", (s) => s.replace("pnpm exec turbo run test --force", "pnpm exec turbo run test")],
  ['paths-ignore widened to "docs/**", which would swallow two gates', "paths-ignore-keeps-the-gates", (s) => s.replace(/- "docs\/docs\/\*\*"/g, '- "docs/**"')],
  ["postgres:16 downgraded to postgres:15", "real-postgres-16", (s) => s.replace("image: postgres:16", "image: postgres:15")],
  ["mongod started without --replSet", "mongod-replica-set", (s) => s.replace("mongod --replSet rs0 --bind_ip_all", "mongod --bind_ip_all")],
  ["the lockfile unfrozen", "frozen-lockfile", (s) => s.replace("pnpm install --frozen-lockfile", "pnpm install --no-frozen-lockfile")],
];

const tmp = mkdtempSync(join(tmpdir(), "prove-ci-workflow-"));
const results = [];
let allCaught = true;

for (const [desc, expectId, mutate] of plants) {
  const planted = mutate(RAW);
  if (planted === RAW) {
    rmSync(tmp, { recursive: true, force: true });
    process.stderr.write(`prove-ci-workflow: THE PLANT DID NOT LAND - ${desc}\n`);
    process.stdout.write(JSON.stringify({ prover: "ci-workflow-structure", pass: false, why: `plant did not land: ${desc}` }) + "\n");
    process.exit(2);
  }
  const path = join(tmp, `ci.${expectId}.yml`);
  writeFileSync(path, planted);
  if (readFileSync(path, "utf8") !== planted) {
    rmSync(tmp, { recursive: true, force: true });
    process.exit(2);
  }

  const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "--workflow", path], { encoding: "utf8" });
  let report = null;
  try {
    report = JSON.parse(r.stdout);
  } catch {
    /* handled below */
  }
  const named = Array.isArray(report?.failures) && report.failures.some((f) => f.check === expectId);
  const caught = r.status === 1 && report?.pass === false && named;
  if (!caught) allCaught = false;
  results.push({ plant: desc, must_redden: expectId, plant_landed: true, status: r.status, named_the_check: named, caught });
  process.stderr.write(`prove-ci-workflow: ${caught ? "caught" : "NOT CAUGHT"} - ${desc} (expected ${expectId}, status ${r.status})\n`);
}

rmSync(tmp, { recursive: true, force: true });
process.stdout.write(
  JSON.stringify({ prover: "ci-workflow-structure", pass: allCaught, workflow: WORKFLOW, checks: checks.length, plants: plants.length, results }, null, 2) + "\n",
);
process.stderr.write(
  `prove-ci-workflow: ${allCaught ? "PASS" : "FAIL"} - ${plants.length} plants, ${results.filter((r) => r.caught).length} caught\n`,
);
process.exit(allCaught ? 0 : 1);
