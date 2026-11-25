/*
 * Q1 — WHY THE UNFORCED ARM OF THE INVARIANT PLANT STAYS GREEN, MEASURED RATHER THAN ASSERTED.
 *
 * `plant-the-invariant.mjs` (cycle 18:18) has three arms and its 22:18 run came back:
 *
 *   escape+abort   10 of 10 RED   - the money assertion itself: "expected 4 to be 2"
 *   abort          10 of 10 GREEN - the negative control
 *   escape          0 of 10 red   - and its requirement is "some-red", so the script's
 *                                   overall verdict is REFUTED and its exit code is 1.
 *
 * The owner's condition at 18:15 was *"let an uncommitted attempt's work reach the database -
 * and the rewritten test must go red"*. It goes red, 10 of 10. So the question the third arm
 * raises is not whether the case has teeth; it is **why the defect alone, unforced, is never
 * observable** — and that must be measured, not explained away, because "the race did not happen
 * to hit it" and "the case cannot see it" look identical from a green run.
 *
 * THE HYPOTHESIS, and it is about ORDER rather than luck:
 *
 *   The only place the raced case can take a natural write conflict is `claimBooksRepost(tx, A)`,
 *   which is the FIRST statement inside the transaction body — before `wait(100)` and before the
 *   probe write. An attempt aborted there has not reached the probe write at all, so there is no
 *   uncommitted work to escape, with or without the defect. The escaped write is only observable
 *   on an attempt aborted AFTER it.
 *
 * THE DISCRIMINATION: the same defect, the same forced abort, moved to the other side of the
 * escaped write. Two arms, round-robin in one window:
 *
 *   escape+abort-AFTER   the 18:18 arm, re-measured here as the positive control -> MUST be RED
 *                        every run (an uncommitted attempt's work reached the database).
 *   escape+abort-BEFORE  the abort moved one line earlier, before the escaped write -> MUST be
 *                        GREEN every run (the aborted attempt wrote nothing outside its tx).
 *
 * If both hold, the redness is caused by WHERE the abort falls relative to the escaped write, so
 * the unforced arm's silence is the order of the case's own statements and not a blind spot in its
 * assertions. If `abort-BEFORE` goes red, the hypothesis is wrong and the third arm's failure is
 * about the assertions after all - which is the owner's "reject whatever the constant's merits".
 *
 * Every verdict comes out of vitest's JSON reporter; a run with no report, an unparseable report,
 * the wrong number of cases or any SKIP is VOID and one void run voids the measurement. The test
 * file is hashed with `git hash-object` before and after the `finally` that restores it, and both
 * hashes go in the report. A timestamp is not evidence and is not used.
 *
 * Usage:
 *   TIER2_INDEX_TEST_URL=mongodb://127.0.0.1:27197/?replicaSet=rs0&directConnection=true \
 *   node scripts/q1/plant-the-invariant-ordering.mjs --runs 6 --out <dir>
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
const RUNS = Number(arg("runs", "6"));
const OUT = path.resolve(arg("out", ".q1-plant-ordering"));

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
const serviceHash = hashOf(SERVICE);

const PROBE_WRITE_TX =
  "await tx.booksRepostGuard.updateMany({ where: { id: probe }, data: { version: { increment: 1 } } });";
const PROBE_WRITE_ESCAPED =
  "await prisma.booksRepostGuard.updateMany({ where: { id: probe }, data: { version: { increment: 1 } } });";
const PROBE_DECL = 'const probe = "000000000000000000000c03";';
const COUNTER = 'const probe = "000000000000000000000c03";\r\n    let forcedAborts = 0;';
const THROW =
  "if (forcedAborts < 2) {\r\n" +
  "            forcedAborts += 1;\r\n" +
  '            throw Object.assign(new Error("planted write conflict"), { code: "P2034" });\r\n' +
  "          }\r\n          ";

/* Every edit asserts it matched AND that its anchor is unique, so a silent no-op cannot be
 * reported as a result. The 18:18 script's own comment records what a non-unique anchor cost. */
const once = (s, needle, what) => {
  const n = s.split(needle).length - 1;
  if (n !== 1) throw new Error(`${what}: the anchor appears ${n} times, not once - the plant would land in the wrong place`);
};

const applyEscape = (s) => {
  once(s, PROBE_WRITE_TX, "the escape");
  return s.replace(PROBE_WRITE_TX, PROBE_WRITE_ESCAPED);
};
const addCounter = (s) => {
  once(s, PROBE_DECL, "the counter");
  return s.replace(PROBE_DECL, COUNTER);
};
/* AFTER: the throw sits between the escaped write and `return true;` - the 18:18 placement. */
const abortAfter = (s) => {
  once(s, PROBE_WRITE_ESCAPED, "the abort-after anchor");
  const at = s.indexOf(PROBE_WRITE_ESCAPED) + PROBE_WRITE_ESCAPED.length;
  const retAt = s.indexOf("return true;", at);
  if (retAt < 0) throw new Error("abort-after found no `return true;` following the escaped write");
  return s.slice(0, retAt) + THROW + s.slice(retAt);
};
/* BEFORE: the same throw, one line earlier - the escaped write is never executed by the attempt
 * that is aborted, which is the whole hypothesis. */
const abortBefore = (s) => {
  once(s, PROBE_WRITE_ESCAPED, "the abort-before anchor");
  return s.replace(PROBE_WRITE_ESCAPED, THROW + PROBE_WRITE_ESCAPED);
};

const ARMS = [
  {
    id: "escape+abort-AFTER",
    predict: "RED on every run - the positive control: an uncommitted attempt's work reached the database",
    mustBe: "all-red",
    build: (s) => abortAfter(addCounter(applyEscape(s))),
  },
  {
    id: "escape+abort-BEFORE",
    predict: "GREEN on every run - the aborted attempt never executed the escaped write, so nothing escaped",
    mustBe: "all-green",
    build: (s) => abortBefore(addCounter(applyEscape(s))),
  },
];

const pad = (i) => String(i).padStart(2, "0");
const results = [];

try {
  for (const a of ARMS) writeFileSync(path.join(OUT, `planted-${a.id.replace(/\+/g, "_")}.ts`), a.build(savedText));

  for (let i = 1; i <= RUNS; i += 1) {
    for (const armSpec of ARMS) {
      writeFileSync(testAbs, armSpec.build(savedText));
      const jsonPath = path.join(OUT, `${armSpec.id.replace(/\+/g, "_")}-run-${pad(i)}.json`);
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
        `run ${pad(i)}/${RUNS}  ${armSpec.id.padEnd(20)}  ` +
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
    const held =
      voided > 0 || mine.length === 0
        ? false
        : a.mustBe === "all-red"
          ? red === mine.length
          : green === mine.length;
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
      "Why is the unforced `escape` arm of the invariant plant green? Is it the ORDER of the case's own statements, or a blind spot in its assertions?",
    hypothesis:
      "the only natural conflict point is claimBooksRepost, the FIRST statement in the transaction body, so an unforced abort never reaches the probe write and leaves nothing to escape",
    theDiscrimination: "the same defect and the same forced abort, moved to the other side of the escaped write",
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
        ? "HYPOTHESIS CONFIRMED - the redness depends on where the abort falls relative to the escaped write, so the unforced arm's silence is the case's statement order and not a missing assertion"
        : "HYPOTHESIS REFUTED - read the arms; if abort-BEFORE went red the explanation is wrong and the rewrite must be re-examined",
    perRun: results,
  };
  writeFileSync(path.join(OUT, "PLANT-ORDERING.json"), JSON.stringify(report, null, 2));
  console.log(`\n${JSON.stringify({ arms: perArm, testFileRestored: restored, verdict: report.verdict }, null, 2)}`);
  process.exitCode = !restored ? 3 : allHeld ? 0 : 1;
}
