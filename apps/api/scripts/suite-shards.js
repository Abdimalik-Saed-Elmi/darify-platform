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
const OUT = flag("out", path.join(os.tmpdir(), "suite-shards"));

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

const norm = (p) => String(p).split("\\").join("/");
const PREFIX = `${norm(ROOT)}/`;
const rel = (f) =>
  norm(f).startsWith(PREFIX) ? norm(f).slice(PREFIX.length) : norm(f);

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
  return out;
}

fs.mkdirSync(OUT, { recursive: true });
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

const pass = !broken.length && !coverage.length && !ONLY;
fs.writeFileSync(
  path.join(OUT, "verdict.json"),
  JSON.stringify(
    {
      pass,
      only: ONLY || undefined,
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

if (ONLY)
  fail(
    `--only=${ONLY} was used: a narrowed suite is never a pass. Shard verdicts: ${JSON.stringify(broken)}`,
  );
if (!pass) {
  for (const b of broken) console.error(`  ${b}`);
  fail([...broken, ...coverage].join(" | "));
}
console.log(
  "\nSUITE SHARDS: PASS - every shard green in both channels, and together they are the whole suite.",
);
