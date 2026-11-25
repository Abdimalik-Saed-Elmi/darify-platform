# Q1b — the per-attempt cost of a money posting, measured under a load we can recreate

**Status:** **MEASURED, 25 November 2026 23:28–23:32.** Four arms, 65 samples, **0 VOID**, the
verdict from its own JSON reporter and its own exit code — `scripts/q1b/attempt-cost-under-load.mjs`,
**exit 0**, artifacts in `Q1b-artifacts-2318/`. **The numbers, what they do and do not settle, and
the one way the run fell short of this ticket's own command are in "THE MEASUREMENT" at the
bottom — including two corrections to this page, the first of which is in the command it names.**

Written 25 November 2026 18:xx as an open ticket. **Everything between here and "THE MEASUREMENT"
is as it was written then and has not been edited to agree with what came back.**

**Who it is for:** whoever takes Q1b. It is self-contained on purpose — the numbers, the command,
the acceptance test and the thing it would change are all here.

---

## The quantity

**One losing attempt of a money posting costs 8.5 ms to 248.4 ms on an idle machine — a factor of
29.** That is not a property of `repost-guard`; it is a property of every money posting in this
system under contention, because every one of them goes through `withCashAndBankTransaction`.

Measured at Q1 (`Q1-the-repost-guard-flake-counted-and-explained.md` §3), through the real code
with `maxAttempts: 1`, 12 of 12 conflicts observed:

| | ms |
|---|---|
| min | 8.5 |
| p50 | 12.7 |
| p90 | 68.6 |
| max | **248.4** |
| mean | 40.2 |

**It is load-bearing for the one named constant.** `CASH_AND_BANK_RETRY_BUDGET_MS` is derived as
*the longest realistic hold (100 ms) + the worst single attempt (248.4 ms) = a 348 ms floor*, then
doubled for load and rounded to 1000 ms. **The doubling is the only part of that arithmetic that
is not measured.** Q1b is what replaces it with a number.

---

## THE LOAD IS NAMED, AND THAT IS THE WHOLE RULING

The owner, 25 November 2026 18:15:

> *"A number from a load nobody chose is the same defect as a budget nobody chose."* **That is my
> own rule turned on the situation correctly, and it is why the ticket is a ticket. But a ticket
> that says "measure under load" without naming which load has the same fault one level up.**
> So name it:
>
> > **Measure it under a load we produce reproducibly — the gate's own five-shard whole-suite
> > run.**
>
> **Not "a busy machine."** A number taken beside a load we can recreate on any machine is a
> number somebody else can check; a number taken beside today's background is the same
> unrepeatable measurement in a different costume.

**So the load is:**

```
node apps/api/scripts/suite-shards.js --shards=5
```

That is the gate's own whole-suite run — the one that reports `5 of 5 shards green` and whose
coverage check requires the files the shards report having run to equal the suite exactly. It is
the right load for three reasons, and they are the reasons rather than a preference:

1. **It is reproducible on any machine**, from the tree, with no setup. Anybody can re-take the
   measurement and get a comparable number — which is the only thing that makes a number
   checkable.
2. **It is the heaviest thing this repository does to itself**, and it is cost-concentrated rather
   than evenly spread: `src/architecture/detached-promises.test.ts` alone re-scans 705 source
   files ten times and holds one worker for about two minutes. A money posting contending for a
   lock while that is happening is the closest thing in the tree to a real month's peak.
3. **It is already the shape of the gate**, so the load is not a one-off rig that rots. If the
   suite grows, the load grows with it, and the measurement stays about this system rather than
   about a synthetic spinner.

---

## What to do

**Run the existing probe beside the named load, and record both numbers in one session.** The
probe is `apps/api/scripts/q1/measure-conflict-latency.ts`; it drives
`withCashAndBankTransaction(..., { maxAttempts: 1 })` against a winner that is deliberately
holding the claim, so the time from entering the attempt to the write conflict coming back **is**
the per-attempt cost. It writes only to its own throwaway database.

```
# its own mongod, replica set, nothing shared
mongod --dbpath <scratch> --port <free> --replSet rs0 --bind_ip 127.0.0.1
mongosh --port <free> --eval 'rs.initiate({_id:"rs0",members:[{_id:0,host:"127.0.0.1:<free>"}]})'
export TIER2_INDEX_TEST_URL='mongodb://127.0.0.1:<free>/?replicaSet=rs0&directConnection=true'

# 1. IDLE arm, first, in the same session - so the ratio is measured and not inherited
Q1_SAMPLES=20 npx ts-node -r tsconfig-paths/register --transpile-only \
  scripts/q1/measure-conflict-latency.ts > idle.json

# 2. LOADED arm: start the named load, and take the probe WHILE it is running
node apps/api/scripts/suite-shards.js --shards=5 &   # the named load
Q1_SAMPLES=20 npx ts-node -r tsconfig-paths/register --transpile-only \
  scripts/q1/measure-conflict-latency.ts > loaded.json
```

**Both arms in the same session, idle first.** The deliverable is **the ratio**, not the absolute:
an absolute number is about one machine, a ratio between two arms taken minutes apart on the same
machine is about the system. Record the shard run's own verdict too — if the load did not actually
run, the loaded arm is not loaded, and a loaded arm that was secretly idle is the same lie as a
skipped test reported green.

---

## Acceptance — what the measurement is allowed to conclude

1. **Re-derive the constant; do not nudge it.** If the loaded `max` is `M`, the floor is
   `100 + M`. If `100 + M > CASH_AND_BANK_RETRY_BUDGET_MS`, **the constant changes, and its
   comment's arithmetic changes with it** — the comment is the thing under review, not the digits.
   If `100 + M` is comfortably under 1000 ms, **the 1000 ms stands and the word "doubled" in its
   comment is replaced by the measurement**, so the last unmeasured step in that arithmetic is
   gone.
2. **Re-check the other bound at the same time.** `CASH_AND_BANK_RETRY_MAX_ATTEMPTS` is 10 because
   ten attempts at the *idle* mean (40.2 ms + 10 ms × attempt of backoff ≈ 850 ms) lands just
   inside the budget — the two bounds are supposed to meet. **At the loaded mean they will not
   meet, and then one of the two is decorative**, which is the fault the pair exists to avoid. Say
   which one, and re-size it.
3. **The unit case moves with the number.** `cash-and-bank-posting.service.test.ts` asserts
   `CASH_AND_BANK_RETRY_BUDGET_MS > 100 + 248.4`. That `248.4` is the idle figure; if the loaded
   figure replaces it, that assertion is what makes the new reason machine-checkable, and it must
   be updated in the same change or the reason has quietly stopped being checked.
4. **A money change needs a reviewer who did not write it.** This one touches how long every
   invoice, receipt and journal posting tries before it gives up.

---

## Why this is not Q1's tail

Q1 asked how long money posting should try before it gives up, and that is answered: one named
number, in one place, with its reason beside it. **Q1b asks what one try costs** — and that
number is an input to Q1's answer, not a detail of it. If the per-attempt cost under real load is
far above 248.4 ms, the budget derived from the idle figure is too small, and it is too small in
the direction that matters: a money posting told "you lost" when it would have won had it tried
for one more attempt's worth of milliseconds.

**And the cap has a second reason to be re-checked under load, which Q1 could not see.** The
attempt cap is what `takeNextNumber` relies on to issue a document number at all: it raises a
`P2034` on a first attempt **by design** and expects the runner to re-run it. A cap sized against
idle costs is a cap sized against the wrong contention — and this one is not a throughput
question, it is whether an invoice gets a number.

---

## Related

- `Q1-the-repost-guard-flake-counted-and-explained.md` — where the idle numbers come from, and the
  plant that refuted the first explanation.
- `Q1-the-budget-gets-one-name-one-place-and-a-reason.md` — the constant, and the arithmetic this
  ticket re-runs.
- `apps/api/scripts/suite-shards.js` — the named load, and why its cost is concentrated in one
  file rather than spread.

---

# THE MEASUREMENT — 25 November 2026, 23:28–23:32

**Four arms, one sampler file, 65 samples, 0 VOID, exit 0.** Every figure below is read out of
`Q1b-artifacts-2318/Q1B-ATTEMPT-COST.json`; the per-sample lists are in it, in the order they were
taken.

| arm | min | p50 | p90 | max | mean | samples |
|---|---|---|---|---|---|---|
| **idle-before** | 8.5 | **10.0** | 14.6 | 186.9 | 19.2 | 20 of 20 conflicts |
| **loaded** — beside the named load | 8.9 | **15.7** | **71.9** | **104.0** | 25.6 | 20 of 20 |
| **idle-after** — the control on the box | 8.4 | **11.0** | 49.2 | 75.7 | 17.1 | 20 of 20 |
| **plant** — 500 ms inserted in the attempt | 515.4 | 523.5 | 551.5 | 551.5 | 527.0 | 5 of 5 |

**What the load did:** the median **×1.57** (10.0 → 15.7 ms) and the p90 **×4.9** (14.6 → 71.9 ms).
**And the box came back**: idle 10.0 ms before, 11.0 ms after, against an allowed drift of 35 ms —
so the loaded number is the load's and not the evening's. That control is here because the owner's
third explanation for Q1's 2-of-20 was the machine, and it would have been this measurement's
third explanation too.

## CORRECTION 1 — the command this page names is a SIX-shard run

This page says `--shards=5`. **In `suite-shards.js`, `--shards=n` is the number of cost-balanced
BUCKETS, and the files in `OWN_SHARD` each get a run on top.** `OWN_SHARD` has exactly one entry
(`src/architecture/detached-promises.test.ts`) and `SHARDS` defaults to 4, so:

- **the gate's own five-shard run is `--shards=4`** — four buckets plus that one file — **and it is
  the default, which is why the gate's own line reads `5 of 5 shards`**;
- `--shards=5`, as written here, is **six** shards and is not the run the owner named.

**The measurement used `--shards=4`.** A load named one shard wrong is the same defect as a budget
nobody chose, one level further down, which is the whole reason this ticket names its load.

## CORRECTION 2 — the 248.4 ms the floor is built on is a FIRST-SAMPLE cost, and it did not reproduce

**In three of the four arms the first sample taken is that arm's largest or second largest:**
186.9 · 71.9 · 49.2 · 551.5. Dropping only the first sample of each arm:

| arm | max, all samples | max, without the first | mean, all | mean, without the first |
|---|---|---|---|---|
| idle-before | **186.9** | **14.6** | 19.2 | 10.4 |
| loaded | 104.0 | **104.0** | 25.6 | 23.2 |
| idle-after | 75.7 | 75.7 | 17.1 | 15.5 |

**On an idle box the entire tail is the first conflict a fresh process sees.** Nineteen of
idle-before's twenty samples fall between 8.5 and 14.6 ms; the twentieth — the first one taken — is
186.9 ms. **The largest attempt seen anywhere in 65 samples this evening is that 186.9 ms, and
`248.4` did not reproduce at all.**

**Under load the tail is NOT only warm-up, and this is the number that matters.** With its first
sample dropped the loaded arm still holds 104.0, 41.0, 37.2 and 32.2 ms — p90 41.0, max 104.0.
**That is a contention tail, measured beside a load anybody can recreate.**

So the floor's second term — *"the worst single attempt, 248.4 ms"* — is an **idle fresh-process
cost**, and the contention cost under the named load is **104 ms, worst of twenty.**

## What this settles for the open decision — and what it does not

**Acceptance test 1 of this ticket:** floor = `100 + loaded max` = `100 + 104` = **204 ms**.

- **Both candidate constants are above it**: 1000 ms (`cbb95618`) is **4.9×** the measured floor,
  2000 ms (`8ae45e45`) is **9.8×**. **The loaded measurement therefore does not discriminate
  between them.** Decision A is exactly as open as it was, and **this measurement cannot be cited
  for either side of it.**
- The unmeasured word *"doubled"* can now be replaced by a measurement — and **the measurement
  makes the floor smaller than the idle arithmetic claimed, not bigger.** Changing the constant or
  its comment is a money change and **is not made here.**

**Acceptance test 2 — do the two bounds still meet?** At the loaded mean (23.2–25.6 ms per attempt)
ten attempts plus the backoff they separate is about `250 + 450` ≈ **700 ms**. So at 1000 ms the
two bounds still meet with the budget ending first only just; **at 2000 ms the attempt cap binds
first and the wall clock becomes the looser bound.** Which of those is wanted is part of decision
A, not a finding of this ticket.

**Acceptance test 3 — the unit case.** It asserts `CASH_AND_BANK_RETRY_BUDGET_MS > 100 + 248.4`.
**Replacing 248.4 with today's figures would make that assertion weaker, not stronger**, which is a
reason to be careful rather than quick. **Not touched.**

**Acceptance test 4 — a reviewer who did not write it.** **Nobody has reviewed any of this.**
Nothing landed on `main`; the measurement and its harness are on `q1-build-lane3` beside the
ticket.

## THE LIMITATION, named rather than smoothed

**The five-shard run did not complete.** It exited **1** about 67 seconds in, during the first
bucket shard, and left only the own-shard's report
(`the-load-shard-own-detached-promises.json` — 10 of 10 passed, `success: true`). **Its own verdict
is not taken, and the artifact says so in those words rather than letting a part-run read as a
completed gate.**

- **What the loaded arm claims is unaffected and is proved.** The load was alive on **31 of 31
  polls** across the arm's 62 seconds, with **19–21 node processes against a 16-process idle
  baseline measured in arm 1.** Every one of the twenty samples was taken beside a running load.
- **What it does not have is the whole span.** The samples sit beside the load's **first 67
  seconds** — the own-shard's two-minute file and the start of the first bucket.
- **Why it stopped, as the likeliest reading and not as a fact:** the load's mongo suites were
  pointed at a fresh empty mongod with no `prisma db push`, so a shard failing there would end the
  run. **The next step of this ticket is the arm re-taken beside a load whose database is prepared
  the way CI prepares it, sampled across the run's whole length.** That is not done.

## The gate, and it is proved both ways

- **`--prove`**: nine synthetic reports through the **same `judge()` the real run uses** — PASS on a
  clean one and FAIL on each of: a VOID arm · a missing arm · the load gone on one poll · the load
  never visible above baseline · too few polls · a plant that did not move the window · no plant at
  all · the box drifting between the idle arms. **9 of 9 as wanted, exit 0**
  (`prove-the-verdict-both-ways.log`).
- **The plant, on the side of the claim.** The claim is *"this window is the attempt's cost"*, so
  the plant goes **inside the attempt body**: 500 ms inserted there moved the measured p50 by
  **512.5 ms** (11.0 → 523.5). The sampler was restored and **the hashes prove it**: `c0ee0616…`
  before, `8b5a55d3…` while planted, `c0ee0616…` after.
- **An arm where a sample sees no conflict is VOID, not slower** — Q1's own standing rule. **0 VOID
  in 65 samples**, and `notConflicts` is empty in all four arm reports.
- **Where it was measured.** `C:/dev/sukaan-wt/q1-loop`, whose `cash-and-bank-posting.service.ts`
  (`d0b193d1`), `repost-guard.ts` (`6d5d9228`) and `schema.prisma` (`b5b83116`) are **byte-identical
  to `main`'s blobs**, proved with `git hash-object` against `git rev-parse main:<path>` rather than
  from a status line or a timestamp. **With `maxAttempts: 1` there is no retry and no budget inside
  the window**, so the figure is a property of the system and not of either candidate constant.
- **Its own two mongods**, 27233 (probe) and 27235 (the load's), started for this run and **shut
  down, both `down` exits 0.** The unowned service on 27017 and the other session's mongods on
  27195/27212/27213 were not touched.

## How to re-take it

```
# in apps/api, on a box of your own
node scripts/q1b/attempt-cost-under-load.mjs --prove     # the verdict function, both ways
node scripts/q1b/attempt-cost-under-load.mjs             # the measurement; writes Q1B-ATTEMPT-COST.json
```

It starts and stops its own two mongods, writes only to its own throwaway database, and names
every arm's samples in its report.
