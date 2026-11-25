/*
 * Q1 (the owner, 25 November 2026, 14:25): "A flaky test is a failing test until its
 * non-determinism is explained. Run it twenty times and count. If it fails once, it is failing.
 * Do not quarantine it, do not wrap it in a retry, and do not let a green run close it."
 *
 * This COUNTS. It changes nothing. It runs `repost-guard.mongo.test.ts` N times against a real
 * mongod and reads every verdict out of vitest's JSON reporter, never out of human output
 * (the standing rule: a verdict is never grepped from a human-readable log).
 *
 * It refuses to report a count it cannot stand behind. A run whose JSON says the suite SKIPPED,
 * or ran a different number of tests than the file declares, is recorded as VOID and the whole
 * measurement exits 2 - because twenty skipped runs look exactly like twenty green ones in a
 * pass/fail tally, and that is the failure mode this script exists not to have.
 *
 * Usage: node scripts/q1/count-repost-guard-runs.mjs --runs 20 --out <dir>
 *   TIER2_INDEX_TEST_URL must point at a local throwaway mongod (the suite's own gate).
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

/*
 * SPAWN `node vitest.mjs`, NOT `npx`. The first version of this script spawned `npx.cmd` without a
 * shell; Node 22 refuses to spawn a `.cmd` directly (CVE-2024-27980), so all twenty runs came back
 * with exit `null`, empty stdout and no report file. The void guard below caught it and refused to
 * publish a count - which is the only reason it is recorded here as a mistake rather than as
 * "twenty green runs".
 */
const require_ = createRequire(import.meta.url);
const VITEST_BIN = path.join(path.dirname(require_.resolve("vitest/package.json")), "vitest.mjs");

const argv = process.argv.slice(2);
const arg = (name, dflt) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : dflt;
};

const RUNS = Number(arg("runs", "20"));
const OUT = path.resolve(arg("out", ".q1-out"));
const TEST_FILE = "src/services/books/repost-guard.mongo.test.ts";
/* The file declares four `it(...)` cases in one describe. A run reporting any other number did
 * not run what we think it ran. */
const EXPECTED_TESTS = 4;
const THE_CASE = "the work a lost claim protects never reaches the database";

if (!process.env.TIER2_INDEX_TEST_URL) {
  console.error("TIER2_INDEX_TEST_URL is not set - the suite would skip and the count would be a lie.");
  process.exit(2);
}
mkdirSync(OUT, { recursive: true });

/*
 * The shapes a failure of THE_CASE can take. They are not the same finding.
 *
 *  - SERIALISED: `expect(entries).toBeGreaterThan(2)` received exactly 2. The two runs never
 *    collided, so nothing was ever retried. The guard was not violated; the test's own SETUP
 *    failed to produce a race. This is the fault the sibling case in the same file already fixed
 *    with a barrier, and this case still has no barrier.
 *  - BUDGET: a write conflict / P2034 / BooksRepostConflict escaped to the caller. The collision
 *    DID happen and the loser's retry budget ran out before the winner released. That is a
 *    statement about what money posting promises under sustained contention.
 *  - INVARIANT: the probe or the guard version is wrong. The only shape that is a money defect,
 *    and the only one the case's own title claims.
 *
 * AND THE LIMIT OF THIS CLASSIFICATION, WHICH MATTERED MORE THAN THE CLASSIFICATION. A BUDGET
 * failure USED TO throw inside the transaction body, so the case's three `expect`s never executed:
 * those runs said NOTHING about whether the invariant held. BUDGET did not mean "the invariant was
 * fine", it meant "the invariant was not checked" - and reading it the other way is exactly how a
 * money defect would have been under-reported here.
 *
 * WHAT CHANGED, 25 November 2026 17:xx (Q1's build, the owner's ruling of 17:15). The case now
 * takes both outcomes through `Promise.allSettled` and asserts the CALLER'S CONTRACT on each - it
 * committed, or it was told it lost - and then asserts the probe moved once per COMMITTED run. So
 * a loser that gives up no longer skips the assertions: the money invariant is examined on every
 * run, including that one. SERIALISED is consequently dead as a shape for this case (the
 * `toBeGreaterThan(2)` assertion it detected is gone, because the arrival of a retry is not what
 * the case is for); its regex is kept because this script is a COUNTER and must classify whatever
 * it is pointed at, including older revisions of the file.
 *
 * Whether a losing attempt can commit is also measured separately and directly by
 * `measure-conflict-latency.ts`, which records a loser that commits as its own finding.
 */
const classify = (messages) => {
  const text = messages.join("\n");
  if (/expected\s+2\s+to\s+be\s+greater\s+than\s+2/i.test(text)) return "SERIALISED";
  if (/P2034|BooksRepostConflict|[Ww]rite ?[Cc]onflict|TransientTransactionError/.test(text)) return "BUDGET";
  if (/version|probe/i.test(text)) return "INVARIANT";
  return "OTHER";
};

const pad = (i) => String(i).padStart(2, "0");
const runs = [];

for (let i = 1; i <= RUNS; i += 1) {
  const jsonPath = path.join(OUT, `run-${pad(i)}.json`);
  if (existsSync(jsonPath)) rmSync(jsonPath);
  const started = Date.now();
  const r = spawnSync(
    process.execPath,
    [VITEST_BIN, "run", TEST_FILE, "--reporter=json", `--outputFile=${jsonPath}`],
    { cwd: process.cwd(), env: process.env, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  const ms = Date.now() - started;
  writeFileSync(
    path.join(OUT, `run-${pad(i)}.stdout.txt`),
    `${r.stdout ?? ""}\n--- stderr ---\n${r.stderr ?? ""}\n--- spawn error ---\n${r.error ? `${r.error.code ?? ""} ${r.error.message}` : "none"}`,
  );

  const run = { n: i, exit: r.status, ms, void: null, total: null, passed: null, failed: null, pending: null, cases: [] };

  if (r.error) {
    /* The run never started. Say so in the void reason instead of blaming the reporter. */
    run.void = `vitest did not start: ${r.error.code ?? ""} ${r.error.message}`;
  } else if (!existsSync(jsonPath)) {
    run.void = "the JSON reporter wrote no file - there is no machine verdict for this run";
  } else {
    let j = null;
    try {
      j = JSON.parse(readFileSync(jsonPath, "utf8"));
    } catch (e) {
      run.void = `the JSON reporter's file did not parse: ${e.message}`;
    }
    if (j) {
      run.total = j.numTotalTests ?? null;
      run.passed = j.numPassedTests ?? null;
      run.failed = j.numFailedTests ?? null;
      run.pending = j.numPendingTests ?? null;
      const assertions = (j.testResults ?? []).flatMap((f) => f.assertionResults ?? []);
      run.cases = assertions.map((a) => ({
        name: a.fullName ?? a.title,
        status: a.status,
        why: a.status === "failed" ? classify(a.failureMessages ?? []) : null,
        message:
          a.status === "failed"
            ? (a.failureMessages ?? []).join("\n").split("\n").slice(0, 8).join(" | ").slice(0, 900)
            : null,
      }));
      if (run.total !== EXPECTED_TESTS) run.void = `ran ${run.total} tests; the file declares ${EXPECTED_TESTS}`;
      else if (run.pending) run.void = `${run.pending} test(s) SKIPPED - the mongo gate did not open`;
    }
  }

  const theCase = run.cases.find((c) => (c.name ?? "").includes(THE_CASE));
  run.theCase = theCase ? theCase.status : null;
  run.theCaseWhy = theCase?.why ?? null;
  run.theCaseMessage = theCase?.message ?? null;
  runs.push(run);
  console.log(
    `run ${pad(i)}/${RUNS}  exit ${run.exit}  ` +
      `${run.void ? `VOID: ${run.void}` : `${run.passed}/${run.total} passed`}  ` +
      `THE CASE: ${run.theCase ?? "not found"}${run.theCaseWhy ? ` (${run.theCaseWhy})` : ""}  ${ms}ms`,
  );
}

const voided = runs.filter((r) => r.void);
const caseFailed = runs.filter((r) => r.theCase === "failed");
const casePassed = runs.filter((r) => r.theCase === "passed");
const byWhy = {};
for (const r of caseFailed) byWhy[r.theCaseWhy] = (byWhy[r.theCaseWhy] ?? 0) + 1;
const otherFailures = runs.flatMap((r) =>
  r.cases
    .filter((c) => c.status === "failed" && !(c.name ?? "").includes(THE_CASE))
    .map((c) => ({ run: r.n, name: c.name, why: c.why, message: c.message })),
);

const summary = {
  question: "Q1: is `the work a lost claim protects never reaches the database` flaky, and why",
  ruling: "a flaky test is a failing test until its non-determinism is explained (owner, 25 Nov 14:25)",
  testFile: TEST_FILE,
  theCase: THE_CASE,
  mongoUrl: process.env.TIER2_INDEX_TEST_URL,
  runs: RUNS,
  voidRuns: voided.length,
  voidReasons: voided.map((r) => ({ run: r.n, why: r.void })),
  theCasePassed: casePassed.length,
  theCaseFailed: caseFailed.length,
  failureShapes: byWhy,
  failingRuns: caseFailed.map((r) => ({ run: r.n, why: r.theCaseWhy, message: r.theCaseMessage })),
  otherCaseFailures: otherFailures,
  verdict:
    voided.length > 0
      ? `VOID - ${voided.length} run(s) produced no trustworthy machine verdict; the count must not be quoted`
      : caseFailed.length > 0
        ? `FAILING - it failed ${caseFailed.length} of ${RUNS} runs, so by the owner's rule it is a failing test`
        : `no failure observed in ${RUNS} runs`,
  perRun: runs.map((r) => ({ n: r.n, exit: r.exit, theCase: r.theCase, why: r.theCaseWhy, ms: r.ms, void: r.void })),
};
writeFileSync(path.join(OUT, "SUMMARY.json"), JSON.stringify(summary, null, 2));
console.log(
  `\n${JSON.stringify(
    {
      voidRuns: summary.voidRuns,
      theCasePassed: summary.theCasePassed,
      theCaseFailed: summary.theCaseFailed,
      failureShapes: summary.failureShapes,
      otherCaseFailures: summary.otherCaseFailures.length,
      verdict: summary.verdict,
    },
    null,
    2,
  )}`,
);
/* exit 1 when it failed at least once, 2 when the measurement itself cannot be trusted */
process.exit(voided.length > 0 ? 2 : caseFailed.length > 0 ? 1 : 0);
