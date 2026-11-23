#!/usr/bin/env node
/*
 * THE WHOLE-SUITE GATE, SHARDED. Item U, decided by the owner on 21 November 2026: "shard it", and
 * then, once the measurement below came in: "give detached-promises its own shard."
 *
 * WHY THIS SCRIPT EXISTS. `vitest run` over all 314 test files returned, repeatedly, 0 test failures
 * and `success: true` in its JSON reporter while exiting 1. The cause is proved by construction
 * (docs/findings/U-exit-code-disagrees-with-the-reporter.md): an unhandled error during the run sets
 * the process exit code to 1, and the JSON reporter HAS NO FIELD IN WHICH TO SAY SO - its top-level
 * keys are the nine counts, `snapshot`, `startTime`, `success` and `testResults`, and nothing else.
 * The error is always the same one: `[vitest-worker]: Timeout calling "onTaskUpdate"`, raised inside
 * vitest's own worker-to-main RPC channel, whose timeout is a hardcoded `DEFAULT_TIMEOUT = 6e4` in
 * node_modules and is not a configuration option.
 *
 * WHAT THE SHARDING MEASURED, WHICH IS THE WHOLE REASON THE PARTITION IS NOT VITEST'S OWN.
 *
 *   4 shards: shards 1, 2 and 4 exited 0. SHARD 3 exited 1 with a green JSON - the same signature,
 *             in a 132-second run, which is half the 248 seconds of the whole suite. So the fault is
 *             not "how long a run lasts". Per-file assertion time, read out of the four reports:
 *             shard 1 37s, shard 2 31s, shard 4 29s, and SHARD 3 148s OF WHICH ONE FILE IS 108.1s.
 *   8 shards: 7 of 8 exited 0. The one that exited 1 was SHARD 5 - the shard holding that same file.
 *
 * THE FAULT FOLLOWED THE FILE ACROSS TWO DIFFERENT PARTITIONS, not the shard index. That is the
 * attribution. `src/architecture/detached-promises.test.ts` re-scans all 705 source files once per
 * case, ten cases, in a single worker. On a 4-core machine that worker holds a core for about two
 * minutes while the main thread orchestrates the others; when main cannot answer the worker's RPC
 * call inside sixty seconds, the worker raises the timeout - outside any test, so the JSON stays
 * green and only the exit code knows. The file carries `{ timeout: 120_000 }` in its own source, so
 * its cost was never a secret; nothing had ever attributed the exit code to it.
 *
 * IT ALSO EXPLAINS THE REFUTATION THAT BROKE THE PREVIOUS HYPOTHESIS. `--maxWorkers=2` was measured
 * on 21 November and did not help (same error, same frame, 47 seconds slower). Fewer workers does not
 * make one greedy worker less greedy, so the starvation survives. A remedy TO-OWNER.md had
 * recommended for two days was wrong, and this is why.
 *
 * SO THE PARTITION IS COST-AWARE, AND VITEST'S OWN `--shard` IS NOT USED. `--shard=i/n` splits the
 * file list by COUNT. The fault is COST, concentrated in one file, so a count-balanced split keeps
 * putting that file in a bucket with dozens of others - which is exactly what both runs above did.
 * This script asks vitest for the file list and partitions it itself: every file in `OWN_SHARD` gets
 * a run to itself, and the rest are dealt round-robin across `--shards=n` buckets.
 *
 * THE DANGER THIS SCRIPT MUST DEFEND AGAINST, which is worse than the fault it cures: a sharded gate
 * can go green BY RUNNING LESS. A shard whose filter matches nothing passes. That is the same bug as
 * the golden-master test under `scripts/` that matched no glob, ran nowhere and reported nothing (see
 * vitest.config.ts) - "a glob that matched nothing". So the shards are never trusted to cover the
 * suite. The script asks vitest itself what the suite is (`vitest list --filesOnly --json`, under a
 * second, 314 files) and then requires the files the shards REPORT HAVING RUN to equal that set
 * EXACTLY: nothing missing, nothing run twice, nothing run that is not in the suite. A coverage hole
 * fails the gate as loudly as a failing test. Now that the partition is this script's own work rather
 * than vitest's, that check is not a formality - it is the thing that proves the partition.
 *
 * MEASURED, SO THAT NONE OF IT RESTS ON ARGUMENT. `vitest list` IGNORES `--shard`: all four "shards"
 * list all 314 files. That is a trap - a per-shard expectation cannot be computed from `list` - and it
 * is why coverage is read back from what the shards themselves reported.
 *
 * THE VERDICT IS AVAILABLE BOTH WAYS, as the house rule requires: this script exits 0 or 1, and
 * writes `verdict.json` beside the shard reports. No verdict is read from human output. The default
 * reporter runs alongside the JSON one in every shard precisely because the JSON cannot carry an
 * unhandled error: when the two channels disagree, the named error is on screen to read.
 *
 * ITS OWN PROOF IS `scripts/prove-suite-shards.js`, which plants a failing test and an unhandled
 * rejection and requires this gate to catch both. Run it after touching this file.
 */
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const VITEST = path.join(ROOT, "node_modules", "vitest", "vitest.mjs");

/*
 * FILES THAT GET A RUN TO THEMSELVES. A file earns its place here BY MEASUREMENT, not by suspicion:
 * it dominates its shard's assertion time, and its shard disagrees with its own reporter. The
 * measurement for the one entry below is in the header - 108.1s of its shard's 148s, and the fault
 * following it from shard 3 of 4 to shard 5 of 8. This gate prints the slowest file in every shard on
 * every run, so the evidence for a future entry is produced without anyone going looking for it.
 *
 * Paths are repository-relative with forward slashes. An entry that matches no file in the suite
 * FAILS THE GATE rather than being skipped, because a renamed file must not silently lose its
 * isolation and take the exit code down with it.
 */
const OWN_SHARD = ["src/architecture/detached-promises.test.ts"];

function flag(name, dflt) {
  const hit = process.argv.slice(2).find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : dflt;
}

const SHARDS = Number(flag("shards", process.env.SUITE_SHARDS || "4"));
/*
 * DEFECT 4 (the gate's own review): the default was a FIXED path with no run id, so two worktrees
 * gating at once wrote into one directory. That is not hypothetical - the reviewer found reports
 * from two different runs over two different trees (308 files and 316) side by side in it, with one
 * shard's report unlinked and never rewritten. The collision mostly produces a FALSE REFUSAL ("the
 * shard wrote no JSON report"), which is the safe direction and still means the gate's answer
 * depends on what else is running on the machine - the exact fault its sibling web gate exists for.
 *
 * The run id is the pid: unique per run, and still a readable path when somebody has to look.
 */
const RUN_ID = `run-${process.pid}`;
const OUT = flag("out", path.join(os.tmpdir(), "suite-shards", RUN_ID));

/*
 * THE PROVING HATCH, AND WHY IT CAN NEVER PRODUCE A PASS. `--only=<text>` keeps just the test files
 * whose path contains <text>, so `scripts/prove-suite-shards.js` can plant a fault and get a verdict
 * in seconds instead of eight minutes. A hatch that narrows the suite is exactly the
 * green-by-running-less danger this gate exists to refuse, so a run that uses it is FORCED to fail:
 * `pass` is false whatever the shards say, and the reason names the hatch. The proof reads the
 * `broken` field - the per-shard verdict - which stays truthful, and coverage is still checked
 * against the narrowed list, so the coverage logic itself is exercised on every proof run.
 */
const ONLY = flag("only", "");

/*
 * A SUITE THAT SKIPS IS NOT A SUITE THAT PASSED (the owner, 23 November 2026, 16:50 decision 2).
 *
 * Thirty `*.mongo.test.ts` files skipped silently for days and this gate stayed green, because a
 * file whose every test is skipped reports `status: "passed"` to the JSON reporter and exits 0.
 * Measured on one such file alone, rather than assumed:
 *     success: true | total 3 | passed 0 | pending 3 | failed 0 | file status: "passed"
 * BOTH channels of the two-way rule said green about a file that tested nothing. That is the same
 * fault as a plant that never applied: a green meaning "I never tested it" wearing the face of "it
 * held", for the third time this month in a different costume.
 *
 * From here a wholly skipped file is a FAULT, named. The only way to skip the mongo suites is to
 * DECLARE it with --no-mongo (or SUITE_NO_MONGO=1), and a declared run can never be mistaken for a
 * full one: `noMongo: true` goes in verdict.json, every skipped file is listed there by name, and
 * the pass line says in words that it was not the whole suite. A declaration is not a hatch - it
 * cannot excuse a NON-mongo file that skips, which stays a fault whatever is declared.
 */
/*
 * DEFECT 3b (the gate's own review, 24 November 2026): this was `!!process.env.SUITE_NO_MONGO`, so
 * every non-empty string turned the escape ON - including "0", "false" and "no". Somebody setting
 * `SUITE_NO_MONGO=0` to mean "run the mongo suites" switched them off. An env var that reads its own
 * negation as assent is worse than no env var.
 */
const envSaysNoMongo = (v) => typeof v === "string" && /^(1|true|yes|on)$/i.test(v.trim());
/*
 * AND A VALUE IT CANNOT READ IS REFUSED RATHER THAN IGNORED. Tightening the parser fixed "0" meaning
 * yes and introduced silence in its place: `SUITE_NO_MONGO=maybe` did nothing at all, so somebody who
 * meant to declare the run got a full gate failing on thirty absent databases and no word about why.
 * Measured before fixing: that is exactly what happened.
 */
const RECOGNISED_NO_MONGO = /^(1|true|yes|on|0|false|no|off)$/i;
const rawNoMongo = process.env.SUITE_NO_MONGO;
if (
  typeof rawNoMongo === "string" &&
  rawNoMongo.trim() !== "" &&
  !RECOGNISED_NO_MONGO.test(rawNoMongo.trim())
) {
  console.error(
    `
SUITE SHARDS: FAILED - SUITE_NO_MONGO is set to ${JSON.stringify(rawNoMongo)}, which this ` +
      "gate does not recognise. It reads 1/true/yes/on and 0/false/no/off. A value it cannot read " +
      "is refused rather than ignored, because ignoring it runs a different gate than the one " +
      "somebody asked for.",
  );
  process.exit(1);
}
const NO_MONGO =
  process.argv.slice(2).includes("--no-mongo") || envSaysNoMongo(rawNoMongo);

const norm = (p) => String(p).split("\\").join("/");
const PREFIX = `${norm(ROOT)}/`;
const rel = (f) =>
  norm(f).startsWith(PREFIX) ? norm(f).slice(PREFIX.length) : norm(f);

/* Suffix match, not a regex: an unescaped dot in a pattern matches any character, and a gate that
 * decides which refusals are excused must not be the place that guess goes wrong. */
const IS_MONGO_SUITE = (f) => norm(f).endsWith(".mongo.test.ts");

/*
 * `fail()` MUST NOT CLOBBER THE DETAILED VERDICT, and in the first draft it did - found by this
 * gate's own first proof run on 21 November 2026. The thin { pass: false, reason } object landed on
 * top of the full report, so the machine-readable channel lost its per-shard rows and its list of
 * uncovered files at precisely the moment a reader needs them. A gate whose JSON goes vaguer when it
 * fails is the same fault as a verdict read from human output, one layer in.
 */
let detailWritten = false;

function fail(why) {
  console.error(`\nSUITE SHARDS: FAILED - ${why}`);
  const at = path.join(OUT, "verdict.json");
  try {
    const base = detailWritten ? JSON.parse(fs.readFileSync(at, "utf8")) : {};
    fs.writeFileSync(
      at,
      JSON.stringify({ ...base, pass: false, reason: why }, null, 2),
    );
  } catch {
    /* the exit code is the verdict that always survives */
  }
  process.exit(1);
}

/* ---- 1. what the whole suite is, according to vitest and not according to this script ---- */
function wholeSuite() {
  const r = spawnSync(
    process.execPath,
    [VITEST, "list", "--filesOnly", "--json"],
    {
      cwd: ROOT,
      encoding: "utf8",
      maxBuffer: 256 * 1024 * 1024,
    },
  );
  if (r.status !== 0)
    fail(`could not list the suite (vitest list exited ${r.status})`);
  const text = String(r.stdout || "");
  const at = text.indexOf("[");
  if (at < 0) fail("vitest list printed no JSON array");
  let parsed = [];
  try {
    parsed = JSON.parse(text.slice(at));
  } catch (e) {
    fail(`vitest list printed unparseable JSON: ${e.message}`);
  }
  let files = parsed.map((x) => norm(x.file || x));
  if (!files.length)
    fail(
      "vitest list found no test files at all - a glob that matched nothing",
    );
  if (ONLY) files = files.filter((f) => f.includes(ONLY));
  if (!files.length) fail(`--only=${ONLY} matched no test file`);
  return files.sort();
}

/*
 * ---- 2. the partition: own-shard files first, then the rest dealt round-robin ----
 *
 * Round-robin rather than contiguous chunks, because the list is sorted by path and contiguous chunks
 * would gather a whole directory - and so a whole family of similarly expensive tests - into one
 * bucket. Dealing them out spreads cost without needing a cost model.
 *
 * Each file is handed to vitest as a positional filter, and vitest turns a filter into a regular
 * expression. A path holding a regex metacharacter would either throw or match something else, so
 * rather than quietly escaping it the gate refuses to run and names the file. Anything that slipped
 * through regardless would still be caught downstream by the coverage check.
 */
function partition(expected) {
  const unsafe = expected.filter((f) => !/^[A-Za-z0-9/._-]+$/.test(rel(f)));
  if (unsafe.length) {
    fail(
      `these test file paths cannot be used as vitest filters unescaped: ${unsafe.map(rel).join(", ")}`,
    );
  }

  if (!ONLY) {
    const missed = OWN_SHARD.filter(
      (want) => !expected.some((f) => rel(f) === want),
    );
    if (missed.length) {
      fail(
        `OWN_SHARD names ${missed.join(", ")}, which is not in the suite any more. A renamed file ` +
          "must not silently lose its own shard - update OWN_SHARD in this script.",
      );
    }
  }

  const own = [];
  const rest = [];
  for (const f of expected) (OWN_SHARD.includes(rel(f)) ? own : rest).push(f);

  const shards = own.map((f) => ({
    label: `own  ${rel(f)}`,
    slug: `own-${rel(f).replace(/[^A-Za-z0-9]+/g, "-")}`,
    files: [f],
  }));
  const buckets = Array.from({ length: SHARDS }, () => []);
  rest.forEach((f, i) => buckets[i % SHARDS].push(f));
  buckets.forEach((files, i) => {
    if (files.length)
      shards.push({
        label: `rest ${i + 1}/${SHARDS}`,
        slug: `rest-${i + 1}-of-${SHARDS}`,
        files,
      });
  });
  return shards;
}

/* ---- 3. run one shard, with both reporters ---- */
function runShard(shard, n, of) {
  const json = path.join(OUT, `shard-${shard.slug}.json`);
  if (fs.existsSync(json)) fs.unlinkSync(json);
  console.log(
    `\n=== shard ${n} of ${of}: ${shard.label}  (${shard.files.length} files) ===============`,
  );
  const began = Date.now();
  const r = spawnSync(
    process.execPath,
    [
      VITEST,
      "run",
      ...shard.files.map(rel),
      "--reporter=default",
      "--reporter=json",
      `--outputFile.json=${norm(json)}`,
    ],
    { cwd: ROOT, stdio: "inherit" },
  );
  const ms = Date.now() - began;
  const out = {
    shard: n,
    label: shard.label,
    asked: shard.files.length,
    exit: r.status,
    ms,
    json: norm(json),
  };
  if (!fs.existsSync(json)) {
    out.reason = "the shard wrote no JSON report";
    return out;
  }
  let j;
  try {
    j = JSON.parse(fs.readFileSync(json, "utf8"));
  } catch (e) {
    out.reason = `the shard JSON will not parse: ${e.message}`;
    return out;
  }
  out.success = j.success;
  out.totalTests = j.numTotalTests;
  out.failedTests = j.numFailedTests;
  out.failedSuites = j.numFailedTestSuites;
  out.pendingTests = j.numPendingTests;
  out.files = (j.testResults || []).map((t) => norm(t.name));

  /* The cost evidence for the next OWN_SHARD entry, produced without anyone going looking for it. */
  const costs = (j.testResults || []).map((t) => ({
    file: rel(t.name),
    ms: Math.round(
      (t.assertionResults || []).reduce((a, x) => a + (x.duration || 0), 0),
    ),
  }));
  costs.sort((a, b) => b.ms - a.ms);
  out.assertionMs = costs.reduce((a, c) => a + c.ms, 0);
  out.slowest = costs.slice(0, 3);

  /*
   * WHAT EACH FILE ACTUALLY RAN. Counted from the per-assertion status rather than from the shard's
   * `numPendingTests`, because a shard total cannot say WHICH file was hollow and the refusal has to
   * name it. "skipped" is what this reporter writes on the assertion while the top-level count calls
   * the same thing "pending"; both spellings are counted, so a reporter that changes its word cannot
   * quietly turn a skip into a run.
   */
  const RAN = new Set(["passed", "failed"]);
  const SKIPPED = new Set(["skipped", "pending", "todo"]);
  out.hollow = [];
  out.partial = [];
  for (const t of j.testResults || []) {
    const a = t.assertionResults || [];
    const ran = a.filter((x) => RAN.has(x.status)).length;
    const skipped = a.filter((x) => SKIPPED.has(x.status)).length;
    if (ran === 0 && (skipped > 0 || a.length === 0))
      out.hollow.push({
        file: rel(t.name),
        skipped,
        mongo: IS_MONGO_SUITE(t.name),
      });
    else if (skipped > 0)
      /*
       * `mongo` IS ON THE RECORD, because the hollow record beside it always carried one and this did
       * not (the gate's second review, 24 November 2026). Without it a consumer reading the JSON
       * cannot tell an EXCUSED partial from a REFUSING one without re-implementing the suffix rule
       * this file deliberately centralises - so the fault I fixed in the human channel was still open
       * in the machine one.
       */
      out.partial.push({ file: rel(t.name), ran, skipped, mongo: IS_MONGO_SUITE(t.name) });
  }
  return out;
}

fs.mkdirSync(OUT, { recursive: true });

/*
 * DEFECT 2: the stale verdict is removed BEFORE the shards start. Per-shard reports were already
 * cleared before use (the author knew to do it); verdict.json was not. A run that dies leaves no
 * verdict now, which is the only honest state for a run that produced none.
 */
const VERDICT = path.join(OUT, "verdict.json");
try {
  fs.rmSync(VERDICT, { force: true });
} catch {
  /* nothing to clear is the normal case */
}

/*
 * THE COMMIT THE VERDICT IS ABOUT - and both halves of this were wrong when first written (the
 * gate's second review, 24 November 2026).
 *
 *   IT READ THE WRONG REPOSITORY. `cwd: process.cwd()` is wherever the caller happened to stand, not
 *   the worktree being gated. Run from the docs checkout, the gate stamped the DOCS repo's HEAD onto
 *   a verdict about eight API test files - the field added so a reader could tell whether a verdict
 *   was theirs, confidently describing a different repository. Every other spawn in this file already
 *   used `cwd: ROOT`; this one did not.
 *
 *   AND IT NAMED THE WRONG COMMIT EVEN SO. A verification run happens BEFORE the change is
 *   committed, so `head` systematically named the code the run did not test - my own artifact for
 *   this gate is stamped with its PARENT - and the commit message's claim "verdict stamped with the
 *   landed commit" was false. A commit alone cannot describe a working tree, so the verdict now says
 *   whether the tree was dirty, and a dirty tree means the commit is a LANDMARK and not an identity.
 */
let HEAD_SHA = "(unknown)";
let TREE_DIRTY = null;
try {
  const git = (args) =>
    require("node:child_process").execFileSync("git", args, { cwd: ROOT, encoding: "utf8" });
  HEAD_SHA = git(["rev-parse", "HEAD"]).trim();
  TREE_DIRTY = git(["status", "--porcelain=v1"]).split("\n").filter((l) => l.trim()).length > 0;
} catch {
  /* a verdict without a commit is still a verdict; it just says so */
}
if (!Number.isInteger(SHARDS) || SHARDS < 1)
  fail(`--shards must be a positive whole number, got ${SHARDS}`);
if (!fs.existsSync(VITEST)) fail(`vitest is not installed at ${VITEST}`);

const expected = wholeSuite();
const plan = partition(expected);
console.log(
  `SUITE SHARDS: ${expected.length} test files in ${plan.length} shards, run one at a time ` +
    `(${plan.length - SHARDS} on their own by measurement, the rest dealt across ${SHARDS}).`,
);
console.log(`Reports in ${norm(OUT)}`);
if (ONLY) {
  console.log(
    `--only=${ONLY} IS THE PROVING HATCH: this run is forced to fail whatever the shards say, ` +
      "because a narrowed suite must never read as a pass. The broken field of verdict.json carries " +
      "the per-shard verdict.",
  );
}

const runs = plan.map((s, i) => runShard(s, i + 1, plan.length));

/* ---- 4. the two-way rule, per shard ---- */
const broken = [];
for (const r of runs) {
  const faults = [];
  if (r.reason) faults.push(r.reason);
  if (r.exit !== 0) faults.push(`exit ${r.exit}`);
  if (r.success === false) faults.push("the JSON reporter says success: false");
  if (r.failedTests > 0) faults.push(`${r.failedTests} failed tests`);
  if (r.failedSuites > 0) faults.push(`${r.failedSuites} failed suites`);
  if ((r.files || []).length !== r.asked)
    faults.push(`asked for ${r.asked} files and ran ${(r.files || []).length}`);
  /*
   * A hollow file is a fault. A mongo one is forgiven ONLY by the declaration, and even then it is
   * recorded rather than forgotten. A non-mongo one is never forgiven: nothing in this suite skips a
   * whole file on purpose, so if one starts, this gate should be what says so.
   *
   * THE MESSAGE DOES NOT NAME AN ENVIRONMENT VARIABLE, and the first version of it did - wrongly.
   * It said "TIER2_INDEX_TEST_URL is set but did not match 127.0.0.1", which was true of 26 of the
   * 30 mongo suites and false of the other four: `src/areas/assoc/*` three use ASSOC_MONGO_TEST_URL
   * (and want a URL carrying a `<name>_test?` database), and `src/areas/sales/double-sale` uses
   * TITLE_TEST_URL. So the gate confidently blamed a variable that was not the one at fault. A gate
   * that guesses the cause is worse than one that reports only what it measured, because the guess
   * is what gets acted on - it points at the file's own header instead, which is where the truth is.
   */
  /*
   * DEFECT 1, found by the gate's own independent review (24 November 2026), and it was the biggest
   * hole in this file: `partial` was computed, collected, printed and written into verdict.json -
   * and NOTHING JUDGED IT. The faults list was built from the exit code, `success`, the failed
   * counts, the file count and `hollow`. So the implemented rule was "a file that ran NOTHING is a
   * fault", while the header above claims the broader one: "A SUITE THAT SKIPS IS NOT A SUITE THAT
   * PASSED".
   *
   * A file that skipped 23 of its 28 tests passed this gate. The reviewer measured it rather than
   * argued it: run all 30 mongo suites with no env vars and TWO of them are partial rather than
   * hollow - `src/lib/partial-unique-indexes.mongo.test.ts` (5 ran, 23 skipped, because one
   * top-level describe of pure-logic tests always runs beside a `describe.skipIf`) and
   * `owner-login.mongo.test.ts` (2 ran, 6 skipped). 29 tests skipped in silence, `declaredSkips: []`,
   * exit 0.
   *
   * And it got WEAKER as the suites got better: adding one env-independent unit test to any of the 28
   * hollow suites moved it from hollow to partial and out of the rule's reach.
   *
   * It is judged on the same terms as hollow: a mongo file is excused only by the declaration and is
   * still recorded; a non-mongo file is never excused, because nothing in this suite skips part of a
   * file on purpose.
   */
  for (const q of r.partial || []) {
    const mongo = IS_MONGO_SUITE(q.file);
    if (mongo && NO_MONGO) continue;
    faults.push(
      mongo
        ? `${q.file} RAN ${q.ran} AND SKIPPED ${q.skipped}. Part of a mongo suite skipping is the ` +
          "same fault as all of it skipping, and it hides better: the file reports passed. Its own " +
          "env switch is named in its header; declare --no-mongo to run without it"
        : `${q.file} RAN ${q.ran} AND SKIPPED ${q.skipped}, and it is not a mongo suite, so no ` +
          "declaration can excuse it. A suite that skips is not a suite that passed",
    );
  }
  for (const h of r.hollow || []) {
    if (h.mongo && NO_MONGO) continue;
    faults.push(
      h.mongo
        ? `${h.file} RAN NOTHING - ${h.skipped} test(s) skipped. Its own env switch did not match; ` +
          "the switch and the URL shape it wants are named in the file's header comment, and they " +
          "are NOT the same for every mongo suite. A suite that skips is not a suite that passed; " +
          "declare --no-mongo to run without it"
        : `${h.file} RAN NOTHING - ${h.skipped} test(s) skipped, and it is not a mongo suite, so no ` +
          "declaration can excuse it",
    );
  }
  if (faults.length) broken.push(`${r.label}: ${faults.join("; ")}`);
}

/* ---- 5. coverage: the shards together must be the suite, exactly ---- */
const ran = [];
for (const r of runs) for (const f of r.files || []) ran.push(f);
const seen = new Set(ran);
const missing = expected.filter((f) => !seen.has(f));
const twice = ran.filter((f, i) => ran.indexOf(f) !== i);
const stranger = [...seen].filter((f) => !expected.includes(f));

/* ---- 6. the report, and a verdict in both channels ---- */
console.log(
  `\n${"=".repeat(96)}\nSUITE SHARDS - ${plan.length} shards\n${"=".repeat(96)}`,
);
console.log(
  "exit  JSON      files  tests  failed  skipped   duration  assert   shard",
);
for (const r of runs) {
  console.log(
    `${String(r.exit).padStart(4)}` +
      `${String(r.success).padStart(10)}` +
      `${String((r.files || []).length).padStart(7)}` +
      `${String(r.totalTests ?? "-").padStart(7)}` +
      `${String(r.failedTests ?? "-").padStart(8)}` +
      `${String(r.pendingTests ?? "-").padStart(9)}` +
      `${((r.ms / 1000).toFixed(1) + "s").padStart(11)}` +
      `${(((r.assertionMs || 0) / 1000).toFixed(0) + "s").padStart(8)}   ` +
      r.label,
  );
  const top = (r.slowest || [])[0];
  if (top && top.ms > 20_000 && r.asked > 1) {
    console.log(
      `${" ".repeat(10)}slowest file here: ${(top.ms / 1000).toFixed(1)}s  ${top.file}`,
    );
    console.log(
      `${" ".repeat(10)}^ a candidate for OWN_SHARD if this shard ever disagrees with its own reporter`,
    );
  }
}
const wall = runs.reduce((a, r) => a + r.ms, 0);
const tests = runs.reduce((a, r) => a + (r.totalTests || 0), 0);
console.log(
  `TOTAL: ${ran.length} files run of ${expected.length} in the suite, ${tests} tests, ${(wall / 1000).toFixed(1)}s`,
);

const coverage = [];
if (missing.length)
  coverage.push(`${missing.length} test files in the suite ran in NO shard`);
if (twice.length)
  coverage.push(`${twice.length} test files ran in more than one shard`);
if (stranger.length)
  coverage.push(`${stranger.length} files ran that the suite does not contain`);
for (const f of missing.slice(0, 10))
  console.error(`  RAN NOWHERE:  ${rel(f)}`);
for (const f of twice.slice(0, 10)) console.error(`  RAN TWICE:    ${rel(f)}`);
for (const f of stranger.slice(0, 10))
  console.error(`  NOT IN SUITE: ${rel(f)}`);

/*
 * THE DECLARED SKIPS, LISTED BY NAME. A --no-mongo run may skip mongo suites and may NOT look like a
 * full one, so what it did not test is written into the verdict rather than left to the reader's
 * memory of which flag somebody passed.
 */
const hollowAll = [];
for (const r of runs) for (const h of r.hollow || []) hollowAll.push(h);
/*
 * R-4b: `declaredSkips` is what a consumer asks "what did this declared run not test?", and it
 * listed only the HOLLOW files - so it answered 28 of 30 and the two partly-skipped suites, with 29
 * tests between them, were in neither this list nor any other machine-readable field. I had fixed
 * that in stdout ("PART TESTED") and called it fixed, which is a verdict read from human output: the
 * one thing the house rule forbids.
 */
const declaredSkips = hollowAll
  .filter((h) => h.mongo)
  .map((h) => h.file)
  .sort();
const partialAll = [];
for (const r of runs) for (const q of r.partial || []) partialAll.push(q);
/*
 * DEFECT 1b: the header promised that under `--no-mongo` "every skipped file is listed there by
 * name". It listed only the HOLLOW ones, so the two partial files and their 29 skipped tests were
 * named in neither `declaredSkips` nor the NOT TESTED list. A declaration that does not disclose
 * what it excused is the same fault as no declaration.
 */
const partialMongo = partialAll.filter((q) => IS_MONGO_SUITE(q.file));
if (NO_MONGO) {
  console.log(
    "\nDECLARED: --no-mongo. " +
      `${declaredSkips.length} mongo suite(s) ran nothing and are excused by the declaration. ` +
      "THIS IS NOT THE WHOLE SUITE, and verdict.json records it as noMongo: true.",
  );
  for (const f of declaredSkips.slice(0, 40)) console.log(`  NOT TESTED:   ${f}`);
  for (const q of partialMongo.slice(0, 40))
    console.log(`  PART TESTED:  ${q.file} - ${q.ran} ran, ${q.skipped} skipped`);
} else if (declaredSkips.length) {
  console.error(
    `\n${declaredSkips.length} mongo suite(s) RAN NOTHING and this run did not declare --no-mongo.`,
  );
}
for (const q of partialAll.slice(0, 10))
  console.log(`  partly skipped: ${q.file} - ${q.ran} ran, ${q.skipped} skipped`);

/*
 * R-1 (the gate's second review): `pass` and the exit code used to be decided SEPARATELY, and on 23
 * November I hardened one and left the other lying - a declared run wrote `pass: true` and exited 9.
 * My own verification artifact proves it. They now come from one pure function, so there is nothing
 * left to disagree with, and that function is proved by `src/architecture/gate-verdict.test.ts`,
 * which this gate's own runner collects - not by a sentence in a commit message.
 */
const { gateVerdict, EXIT_NOT_WHOLE } = require("./gate-verdict.js");
const verdict = gateVerdict({
  broken,
  coverage,
  only: ONLY,
  noMongo: NO_MONGO,
  notTested: declaredSkips.length + partialMongo.length,
});
const pass = verdict.pass;
fs.writeFileSync(
  path.join(OUT, "verdict.json"),
  JSON.stringify(
    {
      pass,
      /*
       * THE REASON TRAVELS WITH THE VERDICT. It used to be written only by `fail()`, so a declared
       * no-mongo run - which does not go through fail() - wrote an EMPTY reason beside pass: false,
       * and a consumer reading the machine channel was told it was not a pass and not told why. Found
       * by running the thing rather than by reading it.
       */
      reason: verdict.reason,
      only: ONLY || undefined,
      /* A green from a declared no-mongo run must never read as a green from the whole suite. */
      /*
       * DEFECT 2 (the gate's own review, 24 November 2026): this file was NEVER CLEARED and carried
       * NOTHING a reader could date. A `pass: true` verdict from 21 November was found sitting in the
       * default output directory - 308 files, 3262 tests, 199 pending, none of the keys added since -
       * beside shard reports from two different runs over two different trees. A gate that dies
       * mid-run (this machine's memory ceiling is a documented event) leaves that file untouched, and
       * the next reader of the JSON channel gets a three-day-old pass for a different suite.
       *
       * So the run now stamps itself. `ranAt`, `head` and `argv` are what let a consumer say "this
       * is not my run" instead of trusting a filename, and the file is unlinked before the shards
       * start so a dead run leaves NO verdict rather than a stale one.
       */
      ranAt: new Date().toISOString(),
      head: HEAD_SHA,
      /*
       * `dirty: true` means `head` is the nearest landmark and NOT what was tested - which is the
       * normal case for a verification run, since the change is not committed yet.
       */
      dirty: TREE_DIRTY,
      argv: process.argv.slice(2),
      noMongo: NO_MONGO,
      wholeSuiteTested: pass && !NO_MONGO,
      declaredSkips,
      hollowFiles: hollowAll,
      partlySkipped: partialAll,
      ownShard: OWN_SHARD,
      shards: plan.length,
      restBuckets: SHARDS,
      expectedFiles: expected.length,
      ranFiles: ran.length,
      totalTests: tests,
      wallMs: wall,
      shardResults: runs.map(({ files, ...keep }) => ({
        ...keep,
        fileCount: (files || []).length,
      })),
      missing: missing.map(rel),
      duplicated: twice.map(rel),
      notInSuite: stranger.map(rel),
      broken,
    },
    null,
    2,
  ),
);
detailWritten = true;

if (verdict.exit === 1) {
  for (const b of broken) console.error(`  ${b}`);
  fail(
    ONLY
      ? `${verdict.reason} Shard verdicts: ${JSON.stringify(broken)}`
      : verdict.reason,
  );
}
/*
 * REFUSED ON THE MEASUREMENT, NOT ON THE DECLARATION. This read `if (NO_MONGO)` alone, so declaring
 * the flag on a machine where every mongo suite DID run refused a genuinely complete, wholly green
 * suite - and printed a line saying suites had not been tested when none had been missed. A peer
 * session found it. The declaration says what is PERMITTED; the report says what was MEASURED.
 */
if (NO_MONGO && declaredSkips.length + partialMongo.length > 0) {
  /*
   * DEFECT 3 (the gate's own review): a declared no-mongo run used to exit 0, so the EXIT-CODE
   * CHANNEL could not tell a whole-suite pass from a 30-suite-short one. The disclosure in the JSON
   * and in the console was good and it was not enough: the house rule is that a consumer may judge
   * from the exit code alone, and `npm test` is `node scripts/suite-shards.js && ...`, which reads
   * nothing else. A `SUITE_NO_MONGO=1` left in a shell made `npm test` succeed with thirty suites
   * untested, warning only in prose.
   *
   * So it exits 9 - not 0, because it is not a pass of the suite; not 1, because nothing is broken
   * and a caller that wants this run can test for 9 deliberately. The sentence says which.
   */
  console.log(
    `\nSUITE SHARDS: NOT THE WHOLE SUITE (exit ${EXIT_NOT_WHOLE}) - every shard green in both ` +
      `channels and every file present, BUT ${declaredSkips.length} declared mongo suite(s) ran ` +
      `nothing and ${partialMongo.length} ran only part. verdict.json says pass: false for the same ` +
      "reason: green as far as it went is not a pass of the suite.",
  );
  process.exit(verdict.exit);
}
console.log(
  "\nSUITE SHARDS: PASS - every shard green in both channels, every file ran something, and " +
    "together they are the whole suite.",
);
