#!/usr/bin/env node
/**
 * TICKET 02's prover.
 *
 * THE CLAIM, in one sentence, because the plant has to be on the side of it:
 *
 *   "The gate can tell a starved worker from a failing test, and says which."
 *
 * That sentence is about what the gate CONCLUDES FROM A REAL RUN'S ARTIFACTS. So each case plants
 * a real fault in a real test file, runs **vitest with the same three reporters and the same
 * environment variable `suite-shards.js` uses**, and feeds the artifacts that run produced through
 * `scripts/gate-classify.js` — the same module the gate requires, not a copy of it.
 *
 * What it deliberately does NOT do: assert on the classifier with hand-written inputs. That would
 * prove a function, not a gate, and the inputs are exactly the thing in question — whether vitest
 * really leaves `success: true` beside exit 1, and whether the extra reporter really catches it.
 *
 * Every case asserts its plant landed before the result is believed, and every planted file is
 * removed afterwards whatever happens.
 *
 *   node scripts/prove-gate-says-which.mjs
 *
 * Exit 0 = every case behaved. 1 = one did not. 2 = the prover could not run.
 */
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, "$1"), "..");

let classifyMod;
try {
  classifyMod = require(path.join(ROOT, "scripts", "gate-classify.js"));
} catch (e) {
  console.error(`PROVER CANNOT RUN: gate-classify.js did not load: ${e.message}`);
  process.exit(2);
}
const { classify, FAILING_TEST, STARVED_WORKER, UNEXPLAINED, CLEAN } = classifyMod;

const VITEST = path.join(ROOT, "node_modules", "vitest", "vitest.mjs");
if (!fs.existsSync(VITEST)) {
  console.error(`PROVER CANNOT RUN: no vitest at ${VITEST}`);
  process.exit(2);
}

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "gate-says-which-"));
const PLANTED = path.join(ROOT, "src", "__gate-plant__.test.ts");

/** Run vitest over one file exactly as suite-shards.js does, and return what the gate would read. */
function runLikeTheGate(label) {
  const json = path.join(scratch, `${label}.json`);
  const unhandled = path.join(scratch, `${label}.unhandled.json`);
  for (const f of [json, unhandled]) if (fs.existsSync(f)) fs.unlinkSync(f);

  const r = spawnSync(
    process.execPath,
    [
      VITEST,
      "run",
      "src/__gate-plant__.test.ts",
      "--reporter=json",
      `--outputFile.json=${json}`,
      "--reporter=./scripts/unhandled-reporter.mjs",
    ],
    {
      cwd: ROOT,
      encoding: "utf8",
      env: { ...process.env, VITEST_UNHANDLED_OUT: unhandled, CI: "1" },
      timeout: 300_000,
    },
  );

  const out = { exit: r.status, unhandledFile: unhandled };
  if (!fs.existsSync(json)) {
    out.reason = "the shard wrote no JSON report";
    return out;
  }
  const j = JSON.parse(fs.readFileSync(json, "utf8"));
  out.success = j.success;
  out.totalTests = j.numTotalTests;
  out.failedTests = j.numFailedTests;
  out.failedSuites = j.numFailedTestSuites;
  out.unhandled = fs.existsSync(unhandled)
    ? JSON.parse(fs.readFileSync(unhandled, "utf8")).errors
    : null;
  return out;
}

const cases = [
  {
    name: "a passing test that leaves an unhandled rejection -> STARVED_WORKER, not a failing test",
    source: `import { describe, expect, it } from "vitest";
describe("every test here passes", () => {
  it("passes, and leaves an unhandled rejection behind it", () => {
    void Promise.reject(new Error("GATE-PLANT: nobody handled this"));
    expect(1).toBe(1);
  });
});
`,
    want: STARVED_WORKER,
    also: (r, cls) => {
      if (r.success !== true) return `expected the JSON reporter to still say success: true, got ${r.success}`;
      if (r.failedTests !== 0) return `expected 0 failed tests, got ${r.failedTests}`;
      if (r.exit === 0) return "expected a non-zero exit from the unhandled rejection";
      if (!/GATE-PLANT/.test(cls.why || "")) return `the verdict does not name the error: ${cls.why}`;
      return null;
    },
  },
  {
    name: "a failing test -> FAILING_TEST, not a starved worker",
    source: `import { describe, expect, it } from "vitest";
describe("one test fails", () => {
  it("fails on purpose", () => {
    expect(1).toBe(2);
  });
});
`,
    want: FAILING_TEST,
    also: (r) => {
      if (r.failedTests < 1) return `expected at least one failed test, got ${r.failedTests}`;
      if (r.exit === 0) return "expected a non-zero exit from a failing test";
      return null;
    },
  },
  {
    name: "a clean file -> CLEAN on both channels",
    source: `import { describe, expect, it } from "vitest";
describe("nothing wrong here", () => {
  it("passes", () => {
    expect(1).toBe(1);
  });
});
`,
    want: CLEAN,
    also: (r) => (r.exit === 0 ? null : `expected exit 0, got ${r.exit}`),
  },
];

const failures = [];
let ran = 0;

function plant(source) {
  fs.writeFileSync(PLANTED, source, "utf8");
  // assert the plant landed, in the file the runner will read, before believing any result
  const onDisk = fs.readFileSync(PLANTED, "utf8");
  return onDisk === source;
}

try {
  for (const c of cases) {
    ran += 1;
    if (!plant(c.source)) {
      failures.push(`${c.name}: THE PLANT DID NOT LAND - the result proves nothing`);
      continue;
    }
    const r = runLikeTheGate(`case-${ran}`);
    const cls = classify(r);
    if (cls.kind !== c.want) {
      failures.push(
        `${c.name}: the gate said ${cls.kind}, wanted ${c.want}. ` +
          `(exit=${r.exit} success=${r.success} failed=${r.failedTests} ` +
          `unhandled=${r.unhandled === null ? "no artifact" : r.unhandled.length})`,
      );
      continue;
    }
    const extra = c.also ? c.also(r, cls) : null;
    if (extra) {
      failures.push(`${c.name}: classified ${cls.kind} but ${extra}`);
      continue;
    }
    console.log(`  ok   ${c.name}`);
  }

  // The fourth case is about the gate's own blindness, and the claim is "it refuses to guess".
  // So the plant removes the ARTIFACT, which is the thing that sentence is about.
  ran += 1;
  if (!plant(cases[0].source)) {
    failures.push("the artifact-removed case: THE PLANT DID NOT LAND");
  } else {
    const r = runLikeTheGate("case-4");
    if (!fs.existsSync(r.unhandledFile)) {
      failures.push("the artifact-removed case: there was no artifact to remove, so the case is vacuous");
    } else {
      fs.unlinkSync(r.unhandledFile);
      r.unhandled = null;
      const cls = classify(r);
      if (cls.kind !== UNEXPLAINED) {
        failures.push(
          `an exit-1 run with a green report and NO artifact: the gate said ${cls.kind}, ` +
            `wanted ${UNEXPLAINED} - it guessed instead of refusing`,
        );
      } else {
        console.log("  ok   an exit-1 run with a green report and no artifact -> UNEXPLAINED, it refuses to guess");
      }
    }
  }
} finally {
  if (fs.existsSync(PLANTED)) fs.unlinkSync(PLANTED);
  try {
    fs.rmSync(scratch, { recursive: true, force: true });
  } catch {
    /* scratch */
  }
}

if (fs.existsSync(PLANTED)) {
  console.error("PROVER CANNOT CONCLUDE: the planted file is still on disk");
  process.exit(2);
}

console.log("");
if (failures.length) {
  for (const f of failures) console.log(`FAIL  ${f}`);
  console.log(`\n${failures.length} of ${ran} case(s) failed`);
  process.exit(1);
}
console.log(`all ${ran} cases behaved: the gate names the class, and every class still fails`);
process.exit(0);
