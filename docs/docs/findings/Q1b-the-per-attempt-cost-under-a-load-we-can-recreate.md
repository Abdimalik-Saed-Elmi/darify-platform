# Q1b — the per-attempt cost of a money posting, measured under a load we can recreate

**Status:** open ticket, written 25 November 2026 18:xx. Nothing in it has been measured yet; the
whole point of the ticket is which load it is measured beside.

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
