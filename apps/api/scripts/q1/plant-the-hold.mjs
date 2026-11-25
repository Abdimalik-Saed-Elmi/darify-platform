/*
 * Q1, the plant - and it goes on the side of the CLAIM, as every gate here must.
 *
 * The claim is "the non-determinism is the winner's hold racing the loser's retry budget".
 * A count alone cannot establish that: a count is consistent with any number of stories. So move
 * the ONE constant the claim names - the winner's `wait(100)` - and predict the direction before
 * running it:
 *
 *   hold 20 ms   far inside the budget: the loser's retries always outlast it  -> expect 0 failures
 *   hold 400 ms  far outside it (max budget is 200 ms): the loser can never
 *                outlast it                                                   -> expect ALL failures
 *
 * If both come out as predicted, the hold-versus-budget relation is the mechanism. If the 400 ms
 * copy still passes, it is not, and the explanation is wrong no matter how well the count fits.
 *
 * NOTHING IS CHANGED IN THE SUITE. The copies are written under a `__q1-plant-` prefix, run, and
 * deleted in a `finally`, and the real test file is read but never written. The copy keeps only the
 * one failing case, so a copy that accidentally kept four would be visible as a wrong test count.
 *
 * Usage: node scripts/q1/plant-the-hold.mjs --runs 5 --out <dir>
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require_ = createRequire(import.meta.url);
const VITEST_BIN = path.join(path.dirname(require_.resolve("vitest/package.json")), "vitest.mjs");

const argv = process.argv.slice(2);
const arg = (n, d) => {
  const i = argv.indexOf(`--${n}`);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : d;
};
const RUNS = Number(arg("runs", "5"));
const OUT = path.resolve(arg("out", ".q1-out/plant"));
const SRC = "src/services/books/repost-guard.mongo.test.ts";
const THE_CASE = "the work a lost claim protects never reaches the database";

if (!process.env.TIER2_INDEX_TEST_URL) {
  console.error("TIER2_INDEX_TEST_URL is not set - the plant would skip and prove nothing.");
  process.exit(2);
}
mkdirSync(OUT, { recursive: true });

const original = readFileSync(SRC, "utf8");

/* Keep the file's imports, the describe header and the hooks; keep exactly one `it`. */
const caseStart = original.indexOf(`  it("${THE_CASE}"`);
if (caseStart < 0) throw new Error("could not find the failing case in the source file");
const header = original.slice(0, original.indexOf('  it("two runs claiming'));
const theCaseText = original.slice(caseStart);
const holds = [...theCaseText.matchAll(/await wait\((\d+)\)/g)];
if (holds.length !== 1) throw new Error(`expected exactly one hold in the case, found ${holds.length}`);

const made = [];
const variant = (holdMs) => {
  const file = `src/services/books/__q1-plant-hold-${holdMs}.mongo.test.ts`;
  const body = `${header}${theCaseText.replace(/await wait\(\d+\)/, `await wait(${holdMs})`)}`;
  /* The database name must differ per variant or two variants would share one collection. */
  writeFileSync(file, body.replace("/books_repost_guard_test?", `/books_repost_guard_plant_${holdMs}?`), "utf8");
  made.push(file);
  return file;
};

const runOnce = (file, tag, i) => {
  const jsonPath = path.join(OUT, `${tag}-${i}.json`);
  if (existsSync(jsonPath)) rmSync(jsonPath);
  const r = spawnSync(process.execPath, [VITEST_BIN, "run", file, "--reporter=json", `--outputFile=${jsonPath}`], {
    cwd: process.cwd(),
    env: process.env,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (r.error) return { void: `vitest did not start: ${r.error.message}` };
  if (!existsSync(jsonPath)) return { void: "no JSON report" };
  const j = JSON.parse(readFileSync(jsonPath, "utf8"));
  const a = (j.testResults ?? []).flatMap((f) => f.assertionResults ?? [])[0];
  if (j.numTotalTests !== 1) return { void: `ran ${j.numTotalTests} tests, the copy declares 1` };
  if (j.numPendingTests) return { void: `${j.numPendingTests} SKIPPED - the mongo gate did not open` };
  return {
    exit: r.status,
    status: a?.status ?? null,
    message: a?.status === "failed" ? (a.failureMessages ?? []).join(" ").slice(0, 300) : null,
  };
};

const results = {};
try {
  for (const holdMs of [20, 400]) {
    const file = variant(holdMs);
    const rows = [];
    for (let i = 1; i <= RUNS; i += 1) {
      const row = runOnce(file, `hold-${holdMs}`, i);
      rows.push(row);
      console.log(`hold ${holdMs}ms  run ${i}/${RUNS}  ${row.void ? `VOID: ${row.void}` : `${row.status} (exit ${row.exit})`}`);
    }
    results[`hold_${holdMs}ms`] = {
      runs: RUNS,
      passed: rows.filter((r) => r.status === "passed").length,
      failed: rows.filter((r) => r.status === "failed").length,
      voided: rows.filter((r) => r.void).length,
      prediction: holdMs === 20 ? "0 failures" : "all failures",
      messages: [...new Set(rows.map((r) => r.message).filter(Boolean))].slice(0, 2),
    };
  }
} finally {
  for (const f of made) if (existsSync(f)) rmSync(f);
  console.log(`\nremoved the plant copies: ${made.join(", ")}`);
}

const short = results.hold_20ms;
const long = results.hold_400ms;
const confirmed = short && long && short.voided === 0 && long.voided === 0 && short.failed === 0 && long.failed === long.runs;
const summary = {
  claim: "the non-determinism is the winner's hold racing the loser's retry budget (max 200 ms)",
  results,
  verdict: confirmed
    ? "CONFIRMED - the hold alone moves the outcome from never-fails to always-fails, in the predicted direction"
    : "NOT CONFIRMED - the hold does not move the outcome as the claim requires; the explanation is wrong",
};
writeFileSync(path.join(OUT, "PLANT.json"), JSON.stringify(summary, null, 2));
console.log(`\n${JSON.stringify(summary, null, 2)}`);
process.exit(confirmed ? 0 : 1);
