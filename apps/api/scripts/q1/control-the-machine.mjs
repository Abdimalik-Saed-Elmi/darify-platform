/*
 * Q1 CONTROL — "the 20/20 has a third explanation" (the owner, 25 November 2026, 18:15):
 *
 *   "2 of 20 was measured under one load. 20 of 20 under another. This is contention-dependent
 *    flakiness — it responds to load. `committed === 2` versus `committed === 1` separates the
 *    budget from the assertion. NEITHER SEPARATES 'the box is quieter now.'
 *
 *    Run the OLD constant, twenty times, now. If it still fails about 2 of 20, the budget change
 *    is real. If it passes 20 of 20 today, the machine changed and neither measurement proves
 *    anything. AND run the new code against the OLD assertion."
 *
 * THIS IS THAT CONTROL, AND IT IS BUILT SO THE MACHINE CANNOT BE THE ANSWER.
 *
 * Two runs in two different hours cannot be compared, because the load between them is
 * unrecorded. So every arm of this matrix is run IN THE SAME WINDOW, ROUND-ROBIN — arm 1 run 1,
 * arm 2 run 1, ... arm N run 1, arm 1 run 2, ... — so whatever load the machine is under is
 * shared by every arm instead of being an unmeasured difference between them. A drift in the
 * background load shifts all arms together; it cannot produce a difference between them.
 *
 * THE ARMS, and there are three code variants rather than two, which the owner's brief did not
 * know to ask for:
 *
 *   old    569ead84 — `maxAttempts ?? 5`, `sleep(random * 20 * attempt)`, NO budget.
 *                     This is the "OLD constant" the control is named for.
 *   q1     cbb95618 — the 17:18 build AS COMMITTED. Its default attempt count reads `?? 1`,
 *                     so the runner makes NO retry at all unless a caller asks by hand. The
 *                     20-of-20 was measured through this. If an arm that never retries is green,
 *                     the green says nothing about a budget.
 *   fixed  the working tree — `?? CASH_AND_BANK_RETRY_MAX_ATTEMPTS` (10) and the 1000 ms budget,
 *                     which is what the 17:18 build MEANT to say and what its own unit case
 *                     asserts.
 *
 *   oldtest 569ead84 — `expect(entries).toBeGreaterThan(2)`: the arrival of a retry.
 *   newtest cbb95618 — the caller's contract: committed, or told it lost, and the probe moved
 *                     once per COMMITTED run.
 *
 * 3 x 2 = six arms. The old constant against the old assertion is the 14:18 measurement repeated
 * today; the fixed code against the old assertion is the owner's second run; and the two
 * q1 arms are the ones that say whether the 20-of-20 ever observed a retry.
 *
 * EVERY VERDICT COMES OUT OF VITEST'S JSON REPORTER. A run that wrote no report, parsed to
 * nothing, ran a number of cases the file does not declare, or SKIPPED, is VOID — and one void
 * run voids the whole measurement, because twenty runs that never started look exactly like
 * twenty green ones.
 *
 * IT CHANGES NOTHING IT DOES NOT PUT BACK. The two working-tree files are hashed with
 * `git hash-object` before the matrix starts and re-hashed after the `finally` has restored them;
 * the hashes are written into the summary. A timestamp is not evidence and is not used.
 *
 * Usage:
 *   TIER2_INDEX_TEST_URL=mongodb://127.0.0.1:27195/?replicaSet=rs0&directConnection=true \
 *   node scripts/q1/control-the-machine.mjs --runs 20 --out <dir>
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require_ = createRequire(import.meta.url);
const VITEST_BIN = path.join(path.dirname(require_.resolve("vitest/package.json")), "vitest.mjs");

const argv = process.argv.slice(2);
const arg = (name, dflt) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : dflt;
};
const RUNS = Number(arg("runs", "20"));
const OUT = path.resolve(arg("out", ".q1-control"));

/* Repo-relative, because `git show` and `git hash-object` speak that language. */
const SERVICE = "apps/api/src/services/financial/cash-and-bank-posting.service.ts";
const TEST = "apps/api/src/services/books/repost-guard.mongo.test.ts";
const TEST_REL_TO_API = "src/services/books/repost-guard.mongo.test.ts";
const EXPECTED_TESTS = 4;
const THE_CASE = "the work a lost claim protects never reaches the database";

const OLD = "569ead84";
const Q1 = "cbb95618";

if (!process.env.TIER2_INDEX_TEST_URL) {
  console.error("TIER2_INDEX_TEST_URL is not set - the suite would skip and the count would be a lie.");
  process.exit(2);
}

const REPO = path.resolve(process.cwd(), "../..");
const git = (args, opts = {}) => {
  const r = spawnSync("git", args, { cwd: REPO, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, ...opts });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr || r.stdout}`);
  return r.stdout;
};
/* Binary-faithful: these files have CRLF endings and a hash must survive a round trip. */
const gitShowBuf = (rev, file) => {
  const r = spawnSync("git", ["show", `${rev}:${file}`], { cwd: REPO, maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`git show ${rev}:${file} failed: ${r.stderr}`);
  return r.stdout;
};
const hashOf = (file) => git(["hash-object", "--", file]).trim();

mkdirSync(OUT, { recursive: true });

const abs = (file) => path.join(REPO, file);
const serviceAbs = abs(SERVICE);
const testAbs = abs(TEST);

/* What the working tree holds right now, and its hash. This is what the `finally` must restore. */
const savedService = readFileSync(serviceAbs);
const savedTest = readFileSync(testAbs);
const hashesBefore = { service: hashOf(SERVICE), test: hashOf(TEST) };

const variants = {
  code: {
    old: gitShowBuf(OLD, SERVICE),
    q1: gitShowBuf(Q1, SERVICE),
    fixed: savedService,
  },
  test: {
    oldtest: gitShowBuf(OLD, TEST),
    newtest: savedTest,
  },
};

/* The arm order below is the round-robin order. */
const ARMS = [
  { id: "old+oldtest", code: "old", test: "oldtest", note: "the 14:18 measurement, repeated today - the owner's control" },
  { id: "q1+newtest", code: "q1", test: "newtest", note: "the 17:18 20-of-20, repeated today" },
  { id: "fixed+oldtest", code: "fixed", test: "oldtest", note: "the owner's second run: new code against the OLD assertion" },
  { id: "fixed+newtest", code: "fixed", test: "newtest", note: "what is actually proposed to land" },
  { id: "q1+oldtest", code: "q1", test: "oldtest", note: "the as-committed default (no retry) against the old assertion" },
  { id: "old+newtest", code: "old", test: "newtest", note: "the old constant against the new assertion" },
];

const classify = (messages) => {
  const text = messages.join("\n");
  if (/expected\s+2\s+to\s+be\s+greater\s+than\s+2/i.test(text)) return "SERIALISED";
  if (/P2034|BooksRepostConflict|[Ww]rite ?[Cc]onflict|TransientTransactionError/.test(text)) return "BUDGET";
  if (/version|probe|committed/i.test(text)) return "INVARIANT";
  return "OTHER";
};

const pad = (i) => String(i).padStart(2, "0");
const results = [];

try {
  for (let i = 1; i <= RUNS; i += 1) {
    for (const armSpec of ARMS) {
      writeFileSync(serviceAbs, variants.code[armSpec.code]);
      writeFileSync(testAbs, variants.test[armSpec.test]);

      const jsonPath = path.join(OUT, `${armSpec.id.replace("+", "_")}-run-${pad(i)}.json`);
      if (existsSync(jsonPath)) rmSync(jsonPath);
      const started = Date.now();
      const r = spawnSync(
        process.execPath,
        [VITEST_BIN, "run", TEST_REL_TO_API, "--reporter=json", `--outputFile=${jsonPath}`],
        { cwd: process.cwd(), env: process.env, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
      );
      const ms = Date.now() - started;

      const run = { arm: armSpec.id, n: i, exit: r.status, ms, void: null, total: null, passed: null, pending: null };
      if (r.error) run.void = `vitest did not start: ${r.error.code ?? ""} ${r.error.message}`;
      else if (!existsSync(jsonPath)) run.void = "the JSON reporter wrote no file - there is no machine verdict for this run";
      else {
        let j = null;
        try {
          j = JSON.parse(readFileSync(jsonPath, "utf8"));
        } catch (e) {
          run.void = `the JSON reporter's file did not parse: ${e.message}`;
        }
        if (j) {
          run.total = j.numTotalTests ?? null;
          run.passed = j.numPassedTests ?? null;
          run.pending = j.numPendingTests ?? null;
          const assertions = (j.testResults ?? []).flatMap((f) => f.assertionResults ?? []);
          const theCase = assertions.find((a) => (a.fullName ?? a.title ?? "").includes(THE_CASE));
          run.theCase = theCase ? theCase.status : null;
          run.why = theCase?.status === "failed" ? classify(theCase.failureMessages ?? []) : null;
          run.message =
            theCase?.status === "failed"
              ? (theCase.failureMessages ?? []).join("\n").split("\n").slice(0, 6).join(" | ").slice(0, 700)
              : null;
          run.otherFailed = assertions
            .filter((a) => a.status === "failed" && !(a.fullName ?? "").includes(THE_CASE))
            .map((a) => a.fullName);
          if (run.total !== EXPECTED_TESTS) run.void = `ran ${run.total} tests; the file declares ${EXPECTED_TESTS}`;
          else if (run.pending) run.void = `${run.pending} test(s) SKIPPED - the mongo gate did not open`;
          else if (!theCase) run.void = "the case under test is not in the report";
        }
      }
      results.push(run);
      console.log(
        `run ${pad(i)}/${RUNS}  ${armSpec.id.padEnd(14)}  exit ${String(run.exit).padStart(4)}  ` +
          `${run.void ? `VOID: ${run.void}` : `${run.passed}/${run.total}`}  ` +
          `THE CASE: ${run.theCase ?? "?"}${run.why ? ` (${run.why})` : ""}  ${ms}ms`,
      );
    }
  }
} finally {
  writeFileSync(serviceAbs, savedService);
  writeFileSync(testAbs, savedTest);
  const hashesAfter = { service: hashOf(SERVICE), test: hashOf(TEST) };
  const restored = hashesAfter.service === hashesBefore.service && hashesAfter.test === hashesBefore.test;
  const perArm = {};
  for (const armSpec of ARMS) {
    const mine = results.filter((r) => r.arm === armSpec.id);
    const shapes = {};
    for (const r of mine.filter((r) => r.theCase === "failed")) shapes[r.why] = (shapes[r.why] ?? 0) + 1;
    perArm[armSpec.id] = {
      note: armSpec.note,
      runs: mine.length,
      void: mine.filter((r) => r.void).length,
      casePassed: mine.filter((r) => r.theCase === "passed").length,
      caseFailed: mine.filter((r) => r.theCase === "failed").length,
      failureShapes: shapes,
      otherCaseFailures: mine.flatMap((r) => r.otherFailed ?? []).length,
      meanMs: mine.length ? Math.round(mine.reduce((a, b) => a + b.ms, 0) / mine.length) : null,
      firstFailureMessage: mine.find((r) => r.theCase === "failed")?.message ?? null,
    };
  }
  const voided = results.filter((r) => r.void);
  const summary = {
    question:
      "Q1 control (owner, 18:15): does the 20-of-20 come from the budget, from the rewritten assertion, or from a quieter machine",
    design:
      "six arms, round-robin in one window, so the machine's load is shared by every arm instead of differing between them",
    mongoUrl: process.env.TIER2_INDEX_TEST_URL,
    runsPerArm: RUNS,
    arms: perArm,
    voidRuns: voided.length,
    voidReasons: voided.map((r) => ({ arm: r.arm, run: r.n, why: r.void })),
    workingTreeRestored: restored,
    hashesBefore,
    hashesAfter,
    perRun: results,
  };
  writeFileSync(path.join(OUT, "CONTROL-MATRIX.json"), JSON.stringify(summary, null, 2));
  console.log(`\n${JSON.stringify({ arms: perArm, voidRuns: voided.length, workingTreeRestored: restored }, null, 2)}`);
  if (!restored) {
    console.error("\nTHE WORKING TREE WAS NOT RESTORED - the hashes differ. Fix this before believing anything above.");
    process.exitCode = 3;
  } else if (voided.length > 0) {
    console.error(`\nVOID: ${voided.length} run(s) produced no trustworthy verdict. The matrix must not be quoted.`);
    process.exitCode = 2;
  } else {
    process.exitCode = 0;
  }
}
