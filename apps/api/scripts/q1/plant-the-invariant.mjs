/*
 * Q1 — THE INVARIANT PLANT (the owner, 25 November 2026, 18:15):
 *
 *   "Plant the defect in the invariant, not the budget - let an uncommitted attempt's work reach
 *    the database - and the rewritten test must go red. If it stays green, THE REWRITE REMOVED THE
 *    TEETH and that is a reject whatever the constant's merits.
 *
 *    That is 'a plant must be on the side of the claim' applied exactly. The claim of requirement
 *    3 was 'the caller's contract holds whatever the budget is.' The plant goes at the contract."
 *
 * THE DEFECT PLANTED IS THE EXACT ONE NAMED. Inside the raced transaction body, the probe write
 *
 *     await tx.booksRepostGuard.updateMany({ where: { id: probe }, ... })
 *
 * becomes
 *
 *     await prisma.booksRepostGuard.updateMany({ where: { id: probe }, ... })
 *
 * so it leaves the transaction. An attempt that is later ABORTED has then already changed the
 * database and nothing rolls it back: *an uncommitted attempt's work reached the database.* The
 * case's money assertion, `versionOf(probe) === committed`, must see it.
 *
 * AND THERE ARE THREE ARMS, BECAUSE ONE WOULD NOT PROVE IT.
 *
 *   escape        the defect alone, racing naturally. It can only be observed on a run where a
 *                 real conflict happened - no aborted attempt, no uncommitted work - so this arm
 *                 measures how often the race itself exposes it and is NOT expected to be 10/10.
 *
 *   escape+abort  the same defect, with an aborted attempt made CERTAIN: each racer's first
 *                 attempt throws a P2034 after the probe write, exactly as `takeNextNumber` does
 *                 by design. Forcing the abort is the plant's SETUP, not the defect - the defect
 *                 is still the escaped write. THIS ARM MUST GO RED ON EVERY RUN. If it does not,
 *                 the rewritten assertion has no teeth and the rewrite is a reject.
 *
 *   abort         THE NEGATIVE CONTROL, and it is the arm that makes the one above mean anything:
 *                 the forced abort WITHOUT the escaped write. The probe write stays inside `tx`,
 *                 so the aborted attempt's work is rolled back with it. THIS ARM MUST STAY GREEN.
 *                 Without it, a red "escape+abort" would only prove that forcing an abort upsets
 *                 the case - not that the case is watching the invariant.
 *
 * It edits one file and puts it back. The file is hashed with `git hash-object` before and after
 * the `finally`, and both hashes go into the report; a timestamp is not evidence and is not used.
 *
 * Usage:
 *   TIER2_INDEX_TEST_URL=mongodb://127.0.0.1:27195/?replicaSet=rs0&directConnection=true \
 *   node scripts/q1/plant-the-invariant.mjs --runs 10 --out <dir>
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
const RUNS = Number(arg("runs", "10"));
const OUT = path.resolve(arg("out", ".q1-plant-invariant"));

const TEST = "apps/api/src/services/books/repost-guard.mongo.test.ts";
const TEST_REL_TO_API = "src/services/books/repost-guard.mongo.test.ts";
const SERVICE = "apps/api/src/services/financial/cash-and-bank-posting.service.ts";
const EXPECTED_TESTS = 4;
const THE_CASE = "the work a lost claim protects never reaches the database";

if (!process.env.TIER2_INDEX_TEST_URL) {
  console.error("TIER2_INDEX_TEST_URL is not set - the suite would skip and a skipped plant is a green lie.");
  process.exit(2);
}

const REPO = path.resolve(process.cwd(), "../..");
const git = (args) => {
  const r = spawnSync("git", args, { cwd: REPO, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr || r.stdout}`);
  return r.stdout;
};
const hashOf = (file) => git(["hash-object", "--", file]).trim();

mkdirSync(OUT, { recursive: true });
const testAbs = path.join(REPO, TEST);
const saved = readFileSync(testAbs);
const savedText = saved.toString("utf8");
const hashBefore = hashOf(TEST);
/*
 * The plant is only meaningful against the runner that is proposed to land. Record which runner
 * is on disk, by hash, so the report cannot be read as having been taken against another one.
 */
const serviceHash = hashOf(SERVICE);

/* --- the three edits, each asserted to have matched, so a silent no-op cannot be reported green --- */

const PROBE_WRITE_TX = "await tx.booksRepostGuard.updateMany({ where: { id: probe }, data: { version: { increment: 1 } } });";
const PROBE_WRITE_ESCAPED = "await prisma.booksRepostGuard.updateMany({ where: { id: probe }, data: { version: { increment: 1 } } });";
/*
 * THE ANCHOR FOR THE COUNTER IS THE RACED CASE'S OWN PROBE ID, AND THAT IS NOT A DETAIL.
 * The first version of this script anchored on `let entries = 0;`, which is NOT unique in the
 * file - the barrier case at the top declares one too. So `String.replace` put the counter in the
 * FIRST case's scope while the throw went into the raced case 170 lines below, and every racer
 * rejected with `ReferenceError: forcedAborts is not defined`. Both planted arms went red, and
 * they went red through the CONTRACT branch (`isRetryableWriteConflict(reason)`), not through the
 * invariant - so the plant would have "confirmed" teeth it had not tested.
 *
 * THE NEGATIVE CONTROL IS WHAT CAUGHT IT. `abort` must stay green and did not, and that refusal
 * is the only reason this is a fixed bug rather than a published result. An arm that must stay
 * green is worth as much as the arm that must go red.
 *
 * `000000000000000000000c03` appears exactly once in the file: it is the raced case's probe.
 */
const ENTRIES_DECL = 'const probe = "000000000000000000000c03";';
const ENTRIES_PLUS_FORCED = 'const probe = "000000000000000000000c03";\r\n    let forcedAborts = 0;';
const FORCED_ABORT =
  "if (forcedAborts < 2) {\r\n" +
  "            forcedAborts += 1;\r\n" +
  "            throw Object.assign(new Error(\"planted write conflict\"), { code: \"P2034\" });\r\n" +
  "          }\r\n          return true;";

const applyEscape = (s) => {
  if (!s.includes(PROBE_WRITE_TX)) throw new Error("the plant did not match the probe write - it would have been a silent no-op");
  return s.replace(PROBE_WRITE_TX, PROBE_WRITE_ESCAPED);
};
const applyForcedAbort = (s) => {
  if (!s.includes(ENTRIES_DECL)) throw new Error("the plant did not match the raced case's probe declaration");
  if (s.split(ENTRIES_DECL).length - 1 !== 1)
    throw new Error("the counter's anchor is not unique in the file - it would land in the wrong case's scope");
  let out = s.replace(ENTRIES_DECL, ENTRIES_PLUS_FORCED);
  /* Only the raced case's `return true;` - it is the one that follows the probe write. */
  const anchor = out.indexOf(PROBE_WRITE_TX) >= 0 ? PROBE_WRITE_TX : PROBE_WRITE_ESCAPED;
  const at = out.indexOf(anchor);
  if (at < 0) throw new Error("the forced-abort plant found no probe write to sit after");
  const retAt = out.indexOf("return true;", at);
  if (retAt < 0) throw new Error("the forced-abort plant found no `return true;` after the probe write");
  out = out.slice(0, retAt) + FORCED_ABORT + out.slice(retAt + "return true;".length);
  return out;
};

const ARMS = [
  {
    id: "escape",
    predict: "RED on the runs where a real conflict happened - the defect alone, not forced",
    mustBe: "some-red",
    build: (s) => applyEscape(s),
  },
  {
    id: "escape+abort",
    predict: "RED on EVERY run - an uncommitted attempt's work is certain to have reached the database",
    mustBe: "all-red",
    build: (s) => applyForcedAbort(applyEscape(s)),
  },
  {
    id: "abort",
    predict: "GREEN on every run - the negative control: an aborted attempt whose work was rolled back with it",
    mustBe: "all-green",
    build: (s) => applyForcedAbort(s),
  },
];

const pad = (i) => String(i).padStart(2, "0");
const results = [];

try {
  /* Write each variant out beside the report, so the plant itself is reviewable and not just described. */
  for (const a of ARMS) writeFileSync(path.join(OUT, `planted-${a.id.replace("+", "_")}.ts`), a.build(savedText));

  for (let i = 1; i <= RUNS; i += 1) {
    for (const armSpec of ARMS) {
      writeFileSync(testAbs, armSpec.build(savedText));
      const jsonPath = path.join(OUT, `${armSpec.id.replace("+", "_")}-run-${pad(i)}.json`);
      if (existsSync(jsonPath)) rmSync(jsonPath);
      const started = Date.now();
      const r = spawnSync(
        process.execPath,
        [VITEST_BIN, "run", TEST_REL_TO_API, "--reporter=json", `--outputFile=${jsonPath}`],
        { cwd: process.cwd(), env: process.env, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
      );
      const ms = Date.now() - started;
      const run = { arm: armSpec.id, n: i, exit: r.status, ms, void: null };
      if (r.error) run.void = `vitest did not start: ${r.error.code ?? ""} ${r.error.message}`;
      else if (!existsSync(jsonPath)) run.void = "no JSON report - there is no machine verdict for this run";
      else {
        let j = null;
        try {
          j = JSON.parse(readFileSync(jsonPath, "utf8"));
        } catch (e) {
          run.void = `the JSON report did not parse: ${e.message}`;
        }
        if (j) {
          run.total = j.numTotalTests ?? null;
          run.pending = j.numPendingTests ?? null;
          const assertions = (j.testResults ?? []).flatMap((f) => f.assertionResults ?? []);
          const theCase = assertions.find((a) => (a.fullName ?? a.title ?? "").includes(THE_CASE));
          run.theCase = theCase ? theCase.status : null;
          run.message =
            theCase?.status === "failed"
              ? (theCase.failureMessages ?? []).join("\n").split("\n").slice(0, 4).join(" | ").slice(0, 500)
              : null;
          if (run.total !== EXPECTED_TESTS) run.void = `ran ${run.total} tests; the file declares ${EXPECTED_TESTS}`;
          else if (run.pending) run.void = `${run.pending} test(s) SKIPPED - the mongo gate did not open`;
          else if (!theCase) run.void = "the case under test is not in the report";
        }
      }
      results.push(run);
      console.log(
        `run ${pad(i)}/${RUNS}  ${armSpec.id.padEnd(13)}  ` +
          `${run.void ? `VOID: ${run.void}` : `THE CASE: ${String(run.theCase).toUpperCase()}`}  ${ms}ms`,
      );
    }
  }
} finally {
  writeFileSync(testAbs, saved);
  const hashAfter = hashOf(TEST);
  const restored = hashAfter === hashBefore;

  const perArm = {};
  let allHeld = true;
  for (const a of ARMS) {
    const mine = results.filter((r) => r.arm === a.id);
    const red = mine.filter((r) => r.theCase === "failed").length;
    const green = mine.filter((r) => r.theCase === "passed").length;
    const voided = mine.filter((r) => r.void).length;
    let held;
    if (voided > 0) held = false;
    else if (a.mustBe === "all-red") held = red === mine.length && mine.length > 0;
    else if (a.mustBe === "all-green") held = green === mine.length && mine.length > 0;
    else held = red > 0;
    if (!held) allHeld = false;
    perArm[a.id] = {
      prediction: a.predict,
      requirement: a.mustBe,
      runs: mine.length,
      red,
      green,
      void: voided,
      predictionHeld: held,
      firstRedMessage: mine.find((r) => r.theCase === "failed")?.message ?? null,
    };
  }

  const report = {
    question:
      "Does the rewritten case still have teeth? Plant the defect in the INVARIANT - let an uncommitted attempt's work reach the database (owner, 18:15)",
    theDefect: `inside the raced transaction, ${PROBE_WRITE_TX} becomes ${PROBE_WRITE_ESCAPED}`,
    whyThreeArms:
      "the defect is only observable when an attempt was aborted; 'abort' is the negative control that proves the redness comes from the escaped write and not from forcing the abort",
    runnerUnderTest: { file: SERVICE, blobHash: serviceHash },
    mongoUrl: process.env.TIER2_INDEX_TEST_URL,
    runsPerArm: RUNS,
    arms: perArm,
    testFileRestored: restored,
    hashBefore,
    hashAfter,
    verdict: !restored
      ? "INVALID - the test file was not restored"
      : allHeld
        ? "CONFIRMED - the rewritten case detects an uncommitted attempt's work reaching the database, and the negative control shows it is the escape it detects"
        : "REFUTED - at least one prediction did not hold; read the arms",
    perRun: results,
  };
  writeFileSync(path.join(OUT, "PLANT-INVARIANT.json"), JSON.stringify(report, null, 2));
  console.log(`\n${JSON.stringify({ arms: perArm, testFileRestored: restored, verdict: report.verdict }, null, 2)}`);
  process.exitCode = !restored ? 3 : allHeld ? 0 : 1;
}
