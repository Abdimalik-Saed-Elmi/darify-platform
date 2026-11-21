# U — why a suite exits 1 while its own JSON reporter says everything passed

**Date:** 21 November 2026. **Item:** U (FROM-OWNER 19 Nov 06:30, ruling 7 — "endorsed, and the rule
is now two-way"). **Status:** explained and attributed. **Not yet clean**; what remains is a gate
decision and it is the owner's.

---

## The answer in one paragraph

**An unhandled error during the run sets vitest's process exit code to 1, and the JSON reporter has
no field in which to say so.** Its top-level keys are `numTotalTestSuites`, `numPassedTestSuites`,
`numFailedTestSuites`, `numPendingTestSuites`, `numTotalTests`, `numPassedTests`, `numFailedTests`,
`numPendingTests`, `numTodoTests`, `snapshot`, `startTime`, `success`, `testResults` — and nothing
else. No `unhandledErrors`, no error count. So when the only fault of a run is an unhandled error,
`success` stays `true`, both failure counts stay `0`, and the process still exits `1`. The two
channels are not in contradiction; they are **measuring different things**, and only one of them can
see this class of failure.

## Proved by construction, not argued

Two probes, each one test, run against vitest 3.2.7 with `--reporter=json`
(`scratchpad/u-probe/`, not committed — the probes are reproduced below and take ten seconds).

| probe | the JSON reporter says | exit |
|---|---|---|
| a passing test, and an `afterAll` that throws | `success: false`, `numFailedTestSuites: 2` | 1 |
| a passing test, and `void Promise.reject(new Error(...))` | **`success: true`, 1 passed, 0 failed, 0 failed suites** | **1** |

```ts
// probe 2 — the one that reproduces U
import { describe, expect, it } from "vitest";
describe("a suite whose tests all pass", () => {
  it("passes, and leaves an unhandled rejection behind it", () => {
    void Promise.reject(new Error("U-PROBE: nobody handled this"));
    expect(1).toBe(1);
  });
});
```

The second row is U's signature exactly: the owner's instance was "8 passed, 0 failed, success true"
with exit 1; item Z's full suite is "3112 passed, 0 failed, success true" with exit 1.

**Under `--reporter=json` alone, the console printed nothing but `JSON report written`.** No error, no
hint. That is why five runs looked like a coin-toss rather than a fault.

### The wrong explanation, and what refuted it

The first explanation drafted for this finding was *a teardown that throws after its tests have
passed*. **Probe 1 refutes it**: a throwing `afterAll` sets `success: false` and
`numFailedTestSuites: 2`, so the reporter and the exit code **agree**. Had that gone into the record
unprobed it would have sent the next reader looking at `afterAll` hooks. The refutation is what
narrowed the search to the one channel the JSON schema has no field for.

## Today's instance, attributed

Re-running the full suite with `--reporter=default --reporter=json` makes vitest print the block the
JSON reporter was suppressing:

```
Vitest caught 1 unhandled error during the test run.
This might cause false positive tests. Resolve unhandled errors to make sure your tests are not affected.

⎯⎯⎯ Unhandled Error ⎯⎯⎯
Error: [vitest-worker]: Timeout calling "onTaskUpdate"
 ❯ Object.onTimeoutError node_modules/vitest/dist/chunks/rpc.-pEldfrD.js:53:10
 ❯ Timeout._onTimeout       node_modules/vitest/dist/chunks/index.B521nVV-.js:59:62

Test Files  288 passed | 26 skipped (314)
Tests  3112 passed | 185 skipped (3297)
Errors  1 error
Duration  248.48s (transform 16.34s, setup 6.07s, collect 312.47s, tests 238.69s, prepare 87.31s)
```

Three things to take from it:

1. **The fault is in vitest's own worker-to-main RPC channel**, not in this codebase. `onTaskUpdate`
   is how a worker reports a task's progress to the main process; it timed out. Zero test failures,
   and no unhandled error of ours.
2. **The default reporter counts it — `Errors 1 error` — and the JSON reporter does not.** That is the
   hole, stated precisely, and it is why the gate must run both.
3. **The machine is saturated.** 4 cores; `collect` 312s and `prepare` 87s against a 248s wall clock,
   so the main thread is competing with its own workers. An RPC timeout is what a starved main thread
   looks like from inside a worker.

## What this does to the standing rule

The old rule — *"a verdict comes from a JSON reporter or an exit code"* — has a hole, and the word
**or** is the hole: the JSON reporter cannot see this class at all, so a gate reading only the JSON
would have called every one of these runs a pass.

The owner's sharpened rule is right and is now implementable:

> **The reporter and the exit code must agree; a disagreement is a failure under both readings, never
> a question to pick the kinder answer to.**

And a disagreement now has a meaning rather than a shrug: **an unhandled error outside the tests.**
The gate change that follows is not a change of verdict — the verdict stays `JSON success` **and**
`exit 0` — it is that **both reporters run**, so the next disagreement arrives named instead of
mysterious. Vitest's own words in that block are the argument for the rule: *"This might cause false
positive tests."*

## The owner's hypothesis — one mongod per agent — fits, and here is the mechanism

All 25 `*.mongo.test.ts` files are gated on `TIER2_INDEX_TEST_URL` and skipped without it
(`describe.skipIf(!local)`), and **each uses a fixed database name** — `b8c_levy_run_test`,
`b15_person_test`, `b21_invitation_test` and so on — dropped before every case. Two agents handed the
same URL therefore share the mongod **and** the database names, so each one's drop wipes the other's
seeded data mid-case. A driver error raised by that arrives outside any test's own frame — a killed
session, a client closed under a pending operation — which is to say **as an unhandled rejection**:
exit 1, reporter green, nothing printed. His ruling removes the cause; the two-reporter change makes
the next one legible.

**One correction to the record.** It was written into `QUEUE.md` earlier today that U and item Z's
exit-1 are "one item, not two". That was an overstatement, corrected the same hour: item Z's runs set
no `TIER2_INDEX_TEST_URL`, so all 25 mongo files skip and no mongod is involved. **One family, two
instances** — and the family is what is explained here.

## What is left, and it is the owner's

U is **explained** but not **clean**, and "clean" was his condition for B landing. Nothing in this
codebase is broken, so there is no defect of ours to fix: the remedy is gate tooling.

See `docs/owner/TO-OWNER.md` section 2 for the measured options. In short: reduce parallelism so the
main thread is not starved, which costs wall-clock, or raise the RPC timeout, which hides a saturated
machine rather than curing it. **A measurement is attached to the choice rather than a guess**, which
is the only form in which it is ready to be decided.

## The measurement, and it refutes the remedy I had been proposing

**For two days `TO-OWNER.md` said "the likely fix is lowering vitest's parallelism". It is not.**
Measured on this machine (4 cores, 16GB), whole suite, both reporters:

| run | duration | unhandled errors | JSON | exit |
|---|---|---|---|---|
| default parallelism | 248.5s | 1 - `Timeout calling "onTaskUpdate"` | `success: true`, 3112 passed, 0 failed | **1** |
| `--maxWorkers=2` | **294.9s** | 1 - the same error, same frame | `success: true`, 3112 passed, 0 failed | **1** |

Halving the workers **did not remove it** and cost 47 seconds. So the starved-main-thread story is at
best incomplete: the RPC call still waited longer than the timeout with half the load.

### What the same day's evidence does point at

Today's plant gate made about 122 small vitest invocations - 23 green baselines and 99 plants - and
**every one produced a usable exit code, with zero `NOT GREEN`, zero `HOLE` and zero
`COULD NOT PLANT`.** The business-day gate exits 0. Every single-file run during the owner-password
work exited 0.

**The disagreement appears only in the whole-suite run.** That moves the suspicion from *how many
workers* to *how long one run lasts*: the birpc timeout is a flat
`const DEFAULT_TIMEOUT = 6e4` - sixty seconds - in
`node_modules/vitest/dist/chunks/index.B521nVV-.js`, and it is **not a vitest config option**. In a
five-minute run with 314 files, one `onTaskUpdate` reply waiting a minute is enough, once, to set the
exit code of an otherwise entirely green suite.

### The options, with what each actually costs

- **(a) Reduce parallelism. MEASURED, AND IT DOES NOT WORK.** 47 seconds slower, same error. Ruled
  out by measurement rather than by argument - and it was my own recommendation, which is why it is
  listed first and struck.
- **(b) Shard the whole-suite run** (by directory, each shard its own JSON + exit code; the gate
  requires every shard green and every exit code 0). **The strongest evidence behind it is above: ~122
  smaller runs today, all with clean exit codes.** Keeps the owner's two-way rule exactly as written
  and patches nothing. **Cost: not measured.** More total wall-clock and a gate script that has to
  aggregate shards.
- **(c) Patch the hardcoded 60s RPC timeout** with `patch-package`, which this repo already uses
  (`postinstall`, and one existing patch for `whatsapp-web.js`). **Cost: small to write.** But it
  silences a symptom of a saturated machine and pins the project to a patched test runner, and
  vitest's own words in that block are *"This might cause false positive tests"* - so raising the
  timeout is agreeing to wait longer for a report that may already be unreliable.
- **(d) Treat a vitest-internal RPC timeout as infrastructure rather than a failure**, with a bounded
  retry. **This is a change to what the gate's verdict MEANS, so it is not mine to take** - it is the
  owner's own rule being relaxed, and the whole point of ruling 7 was that it must not be relaxed
  casually.

**Recommendation: (b).** It is the only one that leaves the two-way rule intact, needs no dependency
patch, and has same-day evidence behind it. It needs measuring before it is costed honestly, and that
measurement is about twenty minutes.

### The procedure that holds either way, and is in force now

**A whole-suite run is made with `--reporter=default --reporter=json`.** The JSON reporter alone
prints nothing but `JSON report written`, so the fault is invisible; the default reporter prints the
`Unhandled Errors` block and counts it as `Errors 1 error`. The verdict still comes from the JSON
plus the exit code - no verdict is read from human output - but when they disagree, the named error
is there to read instead of a mystery. This is a procedure note and not a tooling change, because any
gate script written now would rest on a decision the owner has not yet made.

## Sharded, on the owner's word - and it attributed U to ONE FILE

He ruled on 21 November: **"shard it"**, option (b). The gate is `scripts/suite-shards.js`, and the
first thing it did was refute the explanation written above it.

| run | shards | clean | the one that was not | its wall clock |
|---|---|---|---|---|
| whole suite | 1 | - | the run itself, exit 1 | 248.5s |
| sharded | 4 | 1, 2, 4 | **shard 3**, exit 1, JSON green | 133.9s of 360.5s |
| sharded | 8 | 1, 2, 3, 4, 6, 7, 8 | **shard 5**, exit 1, JSON green | 65s of 304.0s |

**The fault followed the FILE, not the shard index.** Shard 3 of 4 and shard 5 of 8 are different
buckets with different neighbours; the one thing they share is
`src/architecture/detached-promises.test.ts`. Per-file assertion time, read out of the four shard
reports rather than guessed at:

| shard (of 4) | assertion time | of which the slowest file |
|---|---|---|
| 1 | 37s | 12.6s |
| 2 | 31s | 13.6s |
| **3** | **148s** | **108.1s - `src/architecture/detached-promises.test.ts`** |
| 4 | 29s | 6.8s |

That file calls `readSourceFiles()` and re-scans all 705 source files **once per case, ten cases**, in
a single worker. On four cores it holds one for about two minutes while the main thread orchestrates
the other seventy-eight files. When main cannot answer the worker's birpc call inside the hardcoded
sixty seconds, the worker raises `Timeout calling "onTaskUpdate"` - outside any test's frame, so the
JSON stays green and only the exit code knows. The file carries `{ timeout: 120_000 }` in its own
source: its cost was never a secret, and nothing had ever connected it to the exit code.

### The second hypothesis of mine that measurement has now overturned

The section above this one says: *"That moves the suspicion from how many workers to how long one run
lasts."* **That is wrong too, and the shard runs are what show it.** Shard 3 of 4 failed in 133.9s -
roughly half the whole suite - and shard 5 of 8 failed in **65 seconds**, while seven other shards of
the same size and the same duration were clean. Duration is not the variable. The variable is whether
the greedy file is in the bucket.

Two of my explanations for U have now been refuted by measurement: lowering parallelism (the remedy
this file recommended for two days) and run length. Both are left in the record above, struck rather
than deleted, because the refutations are the part worth keeping - the first one is what moved the
search to one run's length, and the second is what moved it to one file.

### Why the gate does not use vitest's own `--shard`

`--shard=i/n` splits the file list by **count**. The fault is **cost**, concentrated in one file, so a
count-balanced split keeps dealing that file into a bucket with dozens of neighbours - which is
exactly what both runs above did. So the gate asks vitest for the file list, partitions it itself,
and gives named files a run of their own. The owner's follow-up ruling: **"give detached-promises its
own shard."**

Two traps found while building it, both by measurement:

- **`vitest list` ignores `--shard`.** All four "shards" list all 314 files. A per-shard expectation
  cannot be computed in advance, which is why coverage is read back from what the shards themselves
  report having run.
- **A sharded gate can go green by RUNNING LESS**, which is worse than the fault it cures. It is the
  same bug as the golden-master test that matched no glob, ran nowhere and reported nothing. So the
  gate requires the files the shards report to equal vitest's own list exactly - nothing missing,
  nothing twice, nothing foreign - and a hole fails it as loudly as a failing test.

### Proved both ways, and the proof is committed

`scripts/prove-suite-shards.js` runs the real gate against a narrowed suite, one single-string plant
at a time, restoring each victim byte-identically and checking the restore by hash. A proof kept in a
scratchpad is the same bug as a test that never runs, so it lives beside the gate.

| plant | what the gate saw | caught |
|---|---|---|
| baseline, nothing planted | every shard green both channels; partition covers the suite exactly | - |
| an ordinary failing test | `exit=1 JSON success=false failedTests=1` | yes |
| **an unhandled rejection - U's signature** | **`exit=1 JSON success=true failedTests=0`** | **yes, by the exit code alone** |
| one file dealt to no shard (planted in the gate itself) | `7/8 files run, missing [counter-floor-survey.mongo.test.ts]`, every shard green | yes |

The third plant is the one that matters now that the partition is the gate's own work rather than
vitest's: it proves the coverage check, which is the only thing standing between a sharded gate and a
green run that tested less than it claimed.
