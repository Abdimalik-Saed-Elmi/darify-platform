#!/usr/bin/env node
// The claim: "no task that decides a verdict is cached in turbo.json."
//
// The plant is on the side of that claim. Each plant below puts a CACHED GATE TASK into a copy of
// turbo.json - the exact thing the sentence says is absent - and requires check-no-cached-gates.mjs
// to redden on it. Every plant is asserted to have landed before the result is believed, because a
// plant that failed to apply is indistinguishable from a guard that held.
//
// The runner here is the same runner the gate uses: the real check script, spawned as a child
// process, reading its input from TURBO_JSON.
//
// Exit 0 = the gate is green on the real file and red on every plant.
// Exit 1 = a plant did not redden it, or the real file is red.
// Exit 2 = the prover could not run.
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";

/** Whole-line // comments only - the exact rule check-no-cached-gates.mjs applies. */
const stripJsonc = (text) => text.replace(/^\s*\/\/.*$/gm, "");
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const CHECK = resolve(HERE, "check-no-cached-gates.mjs");
const TURBO = resolve(ROOT, "turbo.json");
const GATES = resolve(HERE, "gate-tasks.json");

function fail(code, why) {
  process.stderr.write(`prove-no-cached-gates: ${why}\n`);
  process.stdout.write(JSON.stringify({ prover: "no-cached-gates", pass: false, why }) + "\n");
  process.exit(code);
}

let turboText;
try {
  turboText = readFileSync(TURBO, "utf8");
  /*
   * STRIPPED THE SAME WAY check-no-cached-gates.mjs STRIPS IT, and this was a live disagreement.
   * turbo.json is JSONC in practice - turbo accepts // comments - and the check has stripped
   * whole-line comments since it was written. This prover did a raw JSON.parse, so the FIRST
   * comment added to turbo.json (25 November 2026, explaining a package-scoped task) made the
   * prover exit 2, "cannot read the inputs", while the check went on reading the file happily.
   *
   * It refused rather than passing, which is the one mercy in it. But two halves of one gate
   * disagreeing about whether their own input is JSON or JSONC means a comment can switch the
   * prover off, and a gate whose prover is off is a gate nobody is checking.
   */
  JSON.parse(stripJsonc(turboText));
  JSON.parse(readFileSync(GATES, "utf8"));
} catch (e) {
  fail(2, `cannot read the inputs: ${e.message}`);
}

const tmp = mkdtempSync(join(tmpdir(), "prove-no-cached-gates-"));
const results = [];

function runCheck(turboPath) {
  const r = spawnSync(process.execPath, [CHECK], {
    env: { ...process.env, TURBO_JSON: turboPath, GATE_TASKS_JSON: GATES },
    encoding: "utf8",
  });
  if (r.error) fail(2, `could not spawn the check: ${r.error.message}`);
  let report = null;
  try {
    report = JSON.parse(r.stdout);
  } catch {
    /* a check that cannot even emit JSON is a failure the caller sees as status 2 */
  }
  return { status: r.status, report, stderr: r.stderr };
}

// 0. The real file must be green, or nothing below means anything.
const real = runCheck(TURBO);
results.push({ case: "the real turbo.json", status: real.status, pass: real.report?.pass });
if (real.status !== 0 || real.report?.pass !== true) {
  fail(
    1,
    `the real turbo.json is not green (status ${real.status}); fix it before trusting a plant`,
  );
}

// The plants. Each returns [description, mutate(turboObject) -> plantedTaskName].
const plants = [
  [
    "a declared gate task flipped to cache: true",
    (t) => {
      t.tasks.test.cache = true;
      return "test";
    },
  ],
  [
    "a declared gate task with cache omitted (turbo's default is cached)",
    (t) => {
      delete t.tasks["type-check"].cache;
      return "type-check";
    },
  ],
  [
    "a brand-new gate:* task added cached and never declared",
    (t) => {
      t.tasks["gate:planted-n-plus-one"] = { cache: true };
      return "gate:planted-n-plus-one";
    },
  ],
  [
    "a declared gate task deleted from turbo.json altogether",
    (t) => {
      delete t.tasks.lint;
      return "lint";
    },
  ],
];

let allRed = true;
for (const [desc, mutate] of plants) {
  const obj = JSON.parse(stripJsonc(turboText));
  const planted = mutate(obj);
  const path = join(tmp, `turbo.${planted.replace(/[^a-z0-9-]/gi, "_")}.json`);
  writeFileSync(path, JSON.stringify(obj, null, 2));

  // Assert the plant landed, by reading back the file the check will read.
  const back = JSON.parse(readFileSync(path, "utf8"));
  const landed = desc.includes("deleted from turbo.json")
    ? back.tasks[planted] === undefined
    : back.tasks[planted] !== undefined && back.tasks[planted].cache !== false;
  if (!landed) {
    rmSync(tmp, { recursive: true, force: true });
    fail(2, `the plant "${desc}" did not land in ${path}; the result would be meaningless`);
  }

  const r = runCheck(path);
  const named =
    Array.isArray(r.report?.failures) && r.report.failures.some((f) => f.task === planted);
  const red = r.status === 1 && r.report?.pass === false && named;
  if (!red) allRed = false;
  results.push({
    case: desc,
    planted_task: planted,
    plant_landed: true,
    status: r.status,
    pass: r.report?.pass,
    named_the_plant: named,
    reddened: red,
  });
  process.stderr.write(
    `prove-no-cached-gates: ${red ? "reddened" : "DID NOT REDDEN"} - ${desc} (${planted}, status ${r.status})\n`,
  );
}

rmSync(tmp, { recursive: true, force: true });
const pass = allRed;
process.stdout.write(
  JSON.stringify({ prover: "no-cached-gates", pass, plants: plants.length, results }, null, 2) +
    "\n",
);
process.stderr.write(
  `prove-no-cached-gates: ${pass ? "PASS" : "FAIL"} - ${plants.length} plants\n`,
);
process.exit(pass ? 0 : 1);
