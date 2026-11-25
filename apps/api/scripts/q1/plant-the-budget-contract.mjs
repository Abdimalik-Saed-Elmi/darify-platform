/*
 * Q1's BUILD, and its plant goes on the side of the claim.
 *
 * Twenty green runs do not close this (the owner, 25 November 2026, 14:25: "do not let a green
 * run close it"). What the rewritten case CLAIMS is the caller's contract:
 *
 *     a loser either commits nothing or is TOLD it lost - and the probe document moved once per
 *     COMMITTED run, not once per attempt - and that holds WHATEVER THE RETRY BUDGET IS.
 *
 * So this mutates the production code under the case, predicts the direction IN ADVANCE, and
 * reports a prediction that did not come true as its own failure. It changes nothing permanently:
 * every file it touches is copied aside first and restored in a `finally`.
 *
 * Usage:  node scripts/q1/plant-the-budget-contract.mjs --out <dir>
 *   TIER2_INDEX_TEST_URL must point at a local throwaway mongod (the suite's own gate).
 *
 * Exit 0 = every prediction came true, so the case is doing the work it says it does.
 * Exit 1 = a prediction failed: the claim about the test is refuted and must not be quoted.
 * Exit 2 = the measurement itself cannot be trusted (void - no machine verdict).
 */
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require_ = createRequire(import.meta.url);
const VITEST_BIN = path.join(path.dirname(require_.resolve("vitest/package.json")), "vitest.mjs");

const argv = process.argv.slice(2);
const arg = (n, d) => {
  const i = argv.indexOf(`--${n}`);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : d;
};
const OUT = path.resolve(arg("out", ".q1-plant"));

if (!process.env.TIER2_INDEX_TEST_URL) {
  console.error("TIER2_INDEX_TEST_URL is not set - the suite would skip and every verdict would be a lie.");
  process.exit(2);
}
mkdirSync(OUT, { recursive: true });

const TEST_FILE = "src/services/books/repost-guard.mongo.test.ts";
const RUNNER = "src/services/financial/cash-and-bank-posting.service.ts";
const GUARD = "src/services/books/repost-guard.ts";
const EXPECTED_TESTS = 4;
/** The case under test, and the sibling that owns the part this one deliberately stopped asserting. */
const THE_CASE = "the work a lost claim protects never reaches the database";
const THE_BARRIER_CASE = "two runs claiming ONE company";

/** One textual mutation of one file. A mutation whose target is absent is reported, never ignored. */
const edit = (file, from, to) => ({ file, from, to });

const VARIANTS = [
  {
    key: "V1-tiny-but-honest-budget",
    why:
      "The budget is cut to a SINGLE attempt, so the loser gives up at once and is told it lost. " +
      "The owner's point 3 says the assertion must hold whatever the budget is - so this must PASS, " +
      "and it must pass having EXAMINED the invariant rather than by throwing before it.",
    predict: { theCase: "passed", barrier: null },
    edits: [edit(RUNNER, "options.maxAttempts ?? CASH_AND_BANK_RETRY_MAX_ATTEMPTS", "options.maxAttempts ?? 1")],
  },
  {
    key: "V2-the-loser-is-silenced",
    why:
      "The give-up path RETURNS instead of throwing, so a loser neither commits nor is told it lost - " +
      "exactly the half of the contract that would be invisible to a test asserting only 'no error'. " +
      "The probe then moves once while two runs report success, so this must FAIL.",
    predict: { theCase: "failed", barrier: null },
    edits: [
      edit(RUNNER, "options.maxAttempts ?? CASH_AND_BANK_RETRY_MAX_ATTEMPTS", "options.maxAttempts ?? 1"),
      edit(
        RUNNER,
        "      if (attempt >= maxAttempts) throw err;",
        "      if (attempt >= maxAttempts) return undefined as unknown as T;",
      ),
    ],
  },
  {
    key: "V3-the-claim-is-a-no-op",
    why:
      "claimBooksRepost stops claiming anything. Both the case under test and the barrier case " +
      "must FAIL: the guard's version no longer matches the number of committed runs. This is what " +
      "answers 'can the rewritten case pass vacuously' - it cannot, and the barrier case is the " +
      "second net under it.",
    predict: { theCase: "failed", barrier: "failed" },
    edits: [
      edit(
        GUARD,
        "  const bumped = await tx.booksRepostGuard.updateMany({ where: { id: companyId }, data: { version: { increment: 1 } } });",
        "  const bumped = { count: 1 }; void tx; // PLANTED: the claim writes nothing",
      ),
    ],
  },
];

const results = [];
let failedPredictions = 0;
let voided = 0;

for (const v of VARIANTS) {
  const backups = [];
  const jsonPath = path.join(OUT, `${v.key}.json`);
  if (existsSync(jsonPath)) rmSync(jsonPath);
  try {
    for (const e of v.edits) {
      const abs = path.resolve(e.file);
      const bak = path.join(OUT, `${v.key}.${path.basename(e.file)}.bak`);
      copyFileSync(abs, bak);
      backups.push([abs, bak]);
      const before = readFileSync(abs, "utf8");
      if (!before.includes(e.from)) {
        throw new Error(`the mutation target is not in ${e.file} - this plant would have been a no-op`);
      }
      writeFileSync(abs, before.replace(e.from, e.to));
    }

    const r = spawnSync(
      process.execPath,
      [VITEST_BIN, "run", TEST_FILE, "--reporter=json", `--outputFile=${jsonPath}`],
      { cwd: process.cwd(), env: process.env, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
    );
    writeFileSync(path.join(OUT, `${v.key}.stdout.txt`), `${r.stdout ?? ""}\n--- stderr ---\n${r.stderr ?? ""}`);

    const row = { key: v.key, why: v.why, predict: v.predict, exit: r.status, void: null };
    if (r.error) row.void = `vitest did not start: ${r.error.code ?? ""} ${r.error.message}`;
    else if (!existsSync(jsonPath)) row.void = "the JSON reporter wrote no file - there is no machine verdict";
    else {
      const j = JSON.parse(readFileSync(jsonPath, "utf8"));
      const cases = (j.testResults ?? []).flatMap((f) => f.assertionResults ?? []);
      row.total = j.numTotalTests ?? null;
      row.pending = j.numPendingTests ?? null;
      if (row.total !== EXPECTED_TESTS) row.void = `ran ${row.total} tests; the file declares ${EXPECTED_TESTS}`;
      else if (row.pending) row.void = `${row.pending} test(s) SKIPPED - the mongo gate did not open`;
      const pick = (needle) => cases.find((c) => (c.fullName ?? c.title ?? "").includes(needle));
      const theCase = pick(THE_CASE);
      const barrier = pick(THE_BARRIER_CASE);
      row.theCase = theCase?.status ?? null;
      row.theCaseMessage = (theCase?.failureMessages ?? []).join(" | ").slice(0, 600) || null;
      row.barrier = barrier?.status ?? null;
      /*
       * V1 is the one prediction that is not about pass/fail alone: "it passed" would also be true
       * of a case that threw before its assertions, which is the exact fault Q1 found. V1 is
       * therefore only confirmed if the case PASSED, which it cannot do without reaching every
       * `expect` in it.
       */
      row.examinedTheInvariant = row.theCase === "passed";
    }

    if (row.void) {
      voided += 1;
      row.confirmed = null;
    } else {
      const okCase = row.theCase === v.predict.theCase;
      const okBarrier = v.predict.barrier === null || row.barrier === v.predict.barrier;
      row.confirmed = okCase && okBarrier;
      if (!row.confirmed) failedPredictions += 1;
    }
    results.push(row);
    console.log(
      `${v.key}  predicted case=${v.predict.theCase}${v.predict.barrier ? ` barrier=${v.predict.barrier}` : ""}  ` +
        `measured case=${row.theCase} barrier=${row.barrier}  ` +
        `${row.void ? `VOID: ${row.void}` : row.confirmed ? "CONFIRMED" : "*** PREDICTION FAILED ***"}`,
    );
  } catch (err) {
    voided += 1;
    results.push({ key: v.key, void: `the plant could not be applied: ${err.message}`, confirmed: null });
    console.log(`${v.key}  VOID: ${err.message}`);
  } finally {
    for (const [abs, bak] of backups) copyFileSync(bak, abs);
  }
}

const verdict =
  voided > 0
    ? `VOID - ${voided} variant(s) produced no trustworthy machine verdict; nothing here may be quoted`
    : failedPredictions > 0
      ? `NOT CONFIRMED - ${failedPredictions} prediction(s) did not come true; the claim about this case is refuted`
      : "CONFIRMED - the case detects a silenced loser and a no-op claim, and it still passes on a one-attempt budget";

writeFileSync(path.join(OUT, "PLANT.json"), JSON.stringify({ claim: THE_CASE, verdict, results }, null, 2));
console.log(`\n${verdict}`);
process.exit(voided > 0 ? 2 : failedPredictions > 0 ? 1 : 0);
