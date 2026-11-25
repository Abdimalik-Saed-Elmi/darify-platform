# Q1 — the re-post guard flake, counted twenty times and explained, and my first explanation was wrong

**The owner's ruling (25 November 2026, 14:25):** *"A flaky test is a failing test until its
non-determinism is explained... Run it twenty times and count. If it fails once, it is failing. Do
not quarantine it, do not wrap it in a retry, and do not let a green run close it. The flake is the
finding."*

**The count: it failed 2 of 20. It is a failing test.** Nothing in the suite and nothing in
production was changed to produce that number.

The case is the fourth in `apps/api/src/services/books/repost-guard.mongo.test.ts` —
*"the work a lost claim protects never reaches the database."*

---

## 1. The count

Twenty runs of that file against a mongod started for this measurement alone — `127.0.0.1:27191`,
replica set `rs0`, MongoDB 8.2.5 (`one mongod per agent`; the unowned service on 27017 was not
touched). Every verdict read out of vitest's **JSON reporter**, never out of human output.

| | |
|---|---|
| runs | **20** |
| the case failed | **2** |
| the case passed | 18 |
| void runs (no trustworthy machine verdict) | **0** |
| failures in the other three cases of the file | **0** |
| failure shape | **BUDGET ×2** — a write conflict escaping to the caller |

`apps/api/scripts/q1/count-repost-guard-runs.mjs`, artifacts in `Q1-artifacts/idle20-SUMMARY.json`
and `Q1-artifacts/idle20.log`. It exits **1** when the case failed at least once and **2** when the
measurement itself cannot be trusted; this run exited 1.

**The money invariant held wherever it was asserted — and in the two failing runs it was not
asserted at all. That has to be said plainly, because the first draft of this page said it was.**
In the 18 passing runs the probe document moved exactly once per committed transaction and the
guard version was exactly 2. In runs 3 and 5 the test threw at
`repost-guard.mongo.test.ts:211` — inside the transaction body, surfaced through `Promise.all` —
**before any of its three `expect`s executed**, so the test checked nothing about the database in
the runs that matter most. Read from the JSON reports, not inferred: neither failure message
mentions `versionOf` or `toBe(2)`.

What stands in its place is a *direct* measurement of the same property under the same contention,
and it is stronger than the test's own assertion: the latency probe (§3) puts a loser against a
holding winner 12 times, and **12 of 12 were refused — none committed.** The probe is written to
record "the loser COMMITTED while the winner was holding" as its own finding if it ever happens;
its `notConflicts` list is empty. So nothing observed here shows an uncommitted attempt's work
reaching the database. **But the claim rests on that probe, not on the two failing runs.**

What failed, twice, is the *runner*: after its retries ran out, `claimBooksRepost` let a
`PrismaClientKnownRequestError: Transaction failed due to a write conflict or a deadlock` out to the
caller (`repost-guard.ts:111`). The case's title is still true. The case's *runner* is what the
flake is about.

### The void guard is not decorative, and it is the reason this page exists

The first version of the counter spawned `npx.cmd` without a shell. Node 22 refuses that
(CVE-2024-27980), so **all twenty runs failed to start** — exit `null`, no output, no report. The
guard recorded twenty **VOID** runs and the harness exited 2 rather than publishing a count.
Twenty runs that never started look exactly like twenty green ones in a pass/fail tally. That is
the one failure mode a counting script must not have, and it is why the script refuses to report a
number when any run produced no machine verdict, ran a different number of tests than the file
declares, or skipped.

## 2. My first explanation, and the plant that refuted it

**What I claimed first.** The winner claims the guard and then `await wait(100)` before committing,
so the document stays uncommitted for at least 100 ms. The loser's runner
(`withCashAndBankTransaction`) allows `maxAttempts = 5` with a backoff of
`Math.random() * 20 * attempt`, so its four sleeps are drawn from `U[0,20)`, `U[0,40)`, `U[0,60)`,
`U[0,80)`: expectation 100 ms, **maximum 200 ms**. Hold 100, budget mean 100 — a coin flip.
`apps/api/scripts/q1/predict-repost-guard-failure-rate.mjs` reads both constants out of the source
and puts the predicted failure rate at **0.5004** over 2,000,000 draws.

**The measured rate is 2 of 20 — a tenth of that.** So the model was wrong, and a model that only
fits a count is a story. The plant is what settled it.

**The plant goes on the side of the claim.** The claim names one constant, the winner's hold, so the
plant moves that constant and predicts the direction in advance
(`apps/api/scripts/q1/plant-the-hold.mjs`, which copies the case, changes only the hold, runs it,
and deletes the copies in a `finally`):

| hold | predicted | measured |
|---|---|---|
| **20 ms** — far inside the budget | 0 failures | **0 of 5 failed** ✓ |
| **400 ms** — twice the whole 200 ms budget | **all** failures | **2 of 5 failed** ✗ |

**A loser bounded by 200 ms of sleeping cannot outlast a 400 ms hold.** It did, three times out of
five. The verdict file says `NOT CONFIRMED - the hold does not move the outcome as the claim
requires; the explanation is wrong`, and it was right.

## 3. The explanation that survives: the cost of an attempt was never in anybody's arithmetic

What the backoff model leaves out is the **attempt** between two sleeps. The loser re-enters the
body, reads, and tries the claim — and the claim does not fail instantly: the server holds the
write-lock request before answering, and the round trips are on top. **That cost is in nobody's
budget and had never been measured.**

Measured through the real code — `withCashAndBankTransaction(..., { maxAttempts: 1 })`, exactly one
attempt and no retry, against a winner that is holding the claim
(`apps/api/scripts/q1/measure-conflict-latency.ts`):

| one losing attempt | ms |
|---|---|
| min | 8.5 |
| p50 | **12.7** |
| p90 | **68.6** |
| max | **248.4** |
| mean | 40.2 |

12 of 12 samples conflicted; none committed. So the loser's real budget is four sleeps **plus the
four attempts they separate**:

> **expected ≈ 261 ms, and a single attempt's own tail reaches 248 ms — not the 200 ms the backoff
> suggests.**

That reconciles everything the count and the plant showed:

- against a **100 ms** hold the budget usually wins, so the case usually passes — **2 of 20**;
- against a **400 ms** hold the budget sometimes still wins, so it still passes sometimes — **3 of 5**;
- against a **20 ms** hold it always wins — **5 of 5**.

**And this is the non-determinism, named.** It is not the backoff, which is bounded and
well-behaved. It is the per-attempt conflict latency, whose spread on an idle machine is **8.5 ms to
248 ms — a factor of 29** — and which nothing in our code bounds. The hold is a constant; the budget
is a random variable with a long tail and the same order of magnitude. The test fails whenever the
budget's draw comes out short, and the CI failures were that draw coming out short more often under
five-shard load.

**The 100 ms in the test and the `20 * attempt` in the runner have never been stated in relation to
each other, and the relation is not the one either number looks like.**

## 4. What this says about production, which is the part that is not a test problem

`withCashAndBankTransaction` is the runner for money posting. What it promises under sustained
contention is **"about a quarter of a second of trying, with a tail nobody chose"** — and that
number is an accident of two constants in two files, not a decision. The re-post's callers handle
the conflict correctly when it arrives (`isRetryableWriteConflict` matches P2034 and both call sites
treat it as the same outcome), so nothing is silently wrong. But *how long money posting tries
before giving up* has never been a decision, and now it has a measurement.

## 5. What was NOT done

- **Not quarantined, not retried, not skipped.** No `--no-mongo`, no retry wrapper, no `.skip`.
- **The test file and the production code are byte-identical to `main`.** Only new files under
  `apps/api/scripts/q1/` and this finding were added.
- **The fix was not chosen.** Three ways out were already handed over at `7f558b2c` and they promise
  different things; one of them changes money retry semantics. That is the owner's call and it is in
  `TO-OWNER.md`.

## 6. How to re-run it

```
# a mongod of your own, not the machine's service
mongod --dbpath <scratch> --port 27191 --replSet rs0 --bind_ip 127.0.0.1
mongosh --port 27191 --eval 'rs.initiate({_id:"rs0",members:[{_id:0,host:"127.0.0.1:27191"}]})'

cd apps/api
export TIER2_INDEX_TEST_URL='mongodb://127.0.0.1:27191/?replicaSet=rs0&directConnection=true'
node scripts/q1/count-repost-guard-runs.mjs --runs 20 --out <dir>      # exit 1 = it failed at least once
node scripts/q1/plant-the-hold.mjs --runs 5 --out <dir>                # exit 0 = the claim is confirmed
npx ts-node -r tsconfig-paths/register --transpile-only scripts/q1/measure-conflict-latency.ts
node scripts/q1/predict-repost-guard-failure-rate.mjs
```
